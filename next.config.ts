import type { NextConfig } from "next";
import { execSync } from "node:child_process";
import packageJson from "./package.json";

function readGitSha(): string {
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return "unknown";
  }
}

// Content-Security-Policy, sent in REPORT-ONLY mode: browsers report what this policy would block to
// /api/csp-report and block nothing. Once the reports are quiet it can be switched to enforcing.
// 'unsafe-inline' scripts stay because Next's inline bootstrap scripts carry no nonce (static pages can't have one).
// Reports go through report-uri only: every current browser still honours it, while a browser that sees `report-to`
// ignores report-uri and queues reports for the Reporting API, whose delivery could not be verified here.
const CSP_REPORT_PATH = '/api/csp-report';

// Vercel's preview toolbar (comments, feedback) on preview deployments only.
const VERCEL_PREVIEW = process.env.VERCEL_ENV === 'preview';
const vercelLive = (...sources: string[]) => (VERCEL_PREVIEW ? sources : []);

const CSP_DIRECTIVES: Record<string, string[]> = {
  'default-src': ["'self'"],
  'script-src': [
    "'self'",
    "'unsafe-inline'",
    // The shogi engine and the Tomoshibi (Godot) build compile WebAssembly.
    "'wasm-unsafe-eval'",
    // Firebase Auth loads gapi for its sign-in iframe.
    'https://apis.google.com',
    // reCAPTCHA for the phone second factor (sign-in, admin security page).
    'https://www.google.com/recaptcha/',
    'https://www.gstatic.com/recaptcha/',
    // The Realtime Database's long-polling fallback loads scripts from the database host.
    'https://*.firebaseio.com',
    ...vercelLive('https://vercel.live'),
  ],
  'style-src': ["'self'", "'unsafe-inline'", ...vercelLive('https://vercel.live')],
  // Images come from many hosts (hobby items, blog content, profile images, Starcat portraits); https: keeps it to TLS.
  'img-src': ["'self'", 'data:', 'blob:', 'https:'],
  // next/font self-hosts Geist, so no font host is needed.
  'font-src': ["'self'", 'data:', ...vercelLive('https://vercel.live', 'https://assets.vercel.com')],
  'connect-src': [
    "'self'",
    // Firebase Auth (identitytoolkit, securetoken), Firestore, Storage uploads, the shogi weights bucket.
    'https://*.googleapis.com',
    // Realtime Database (online rooms).
    'https://*.firebaseio.com',
    'wss://*.firebaseio.com',
    // Cloud Functions called from the browser (v1 and v2 URLs).
    'https://*.cloudfunctions.net',
    'https://*.a.run.app',
    ...vercelLive('https://vercel.live', 'wss://ws-us3.pusher.com'),
  ],
  'frame-src': [
    "'self'",
    // Video embeds in rich text (the providers src/lib/sanitizeHtml.ts lets through).
    'https://www.youtube.com',
    'https://youtube.com',
    'https://www.youtube-nocookie.com',
    'https://player.vimeo.com',
    // Firebase Auth's sign-in helper iframe on the auth domain.
    'https://*.firebaseapp.com',
    'https://www.google.com/recaptcha/',
    'https://recaptcha.google.com',
    ...vercelLive('https://vercel.live'),
  ],
  'media-src': ["'self'", 'data:', 'blob:'],
  'worker-src': ["'self'", 'blob:'],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'self'"],
  'frame-ancestors': ["'none'"],
  'report-uri': [CSP_REPORT_PATH],
};

function serializeCsp(directives: Record<string, string[]>): string {
  return Object.entries(directives)
    .map(([name, sources]) => [name, ...sources].join(' '))
    .join('; ');
}

const CSP_REPORT_ONLY = serializeCsp(CSP_DIRECTIVES);
// The Tomoshibi build is framed by its own page on this site (see the X-Frame-Options exception below).
const CSP_REPORT_ONLY_SAME_ORIGIN_FRAMING = serializeCsp({ ...CSP_DIRECTIVES, 'frame-ancestors': ["'self'"] });

const nextConfig: NextConfig = {
  // Build metadata exposed to the browser. Used by the client-side activity
  // log helper and the Cloud Function fetch wrapper to attach
  // x-app-version / x-app-build-sha headers, which the backend stores on
  // every activity_logs row for deploy correlation.
  env: {
    NEXT_PUBLIC_APP_VERSION: packageJson.version,
    NEXT_PUBLIC_APP_BUILD_SHA: readGitSha(),
    // A build on Vercel ships without the shogi AI's 94.7MB weights (.vercelignore), and its worker fetches them from
    // the public asset bucket instead; anywhere else they are in public/ as before. See ShogiImproved/weightsAsset.ts.
    NEXT_PUBLIC_SHOGI_WEIGHTS_REMOTE: process.env.VERCEL === "1" ? "1" : "",
    // Only a build on Vercel sends activity logs on to production's activity_logs; CI's e2e server and a developer's
    // server drop them. See src/app/api/_lib/activityLogForwarding.ts.
    ACTIVITY_LOG_BUILT_ON_VERCEL: process.env.VERCEL === "1" ? "1" : "",
  },

  // Disable React StrictMode to suppress warnings from third-party packages
  reactStrictMode: false,

  // Don't advertise the framework in an `X-Powered-By` response header.
  poweredByHeader: false,

  experimental: {
    // How Turbopack groups CSS modules into the stylesheets a route links. The default ("loose") merged the
    // modules of unrelated routes into shared files: every medal machine linked Baccarat's, Blackjack's,
    // Craps', Fishing's, Janken's, Mahjong's and the shogi pieces' styles (about 36 KB brotli of
    // render-blocking CSS it never uses), and the home page and /blog the memory dashboard's, /projects',
    // /growth's and /tools'. "graph" groups modules by the routes that import them together. On this app
    // it links less CSS on every route (none more; 12 routes link one more, smaller file), and every route
    // still renders with the same computed styles.
    cssChunking: 'graph',
    // Don't reuse Turbopack's build cache (on by default since Next 16.3; Vercel restores `.next/cache` from the
    // previous deployment). On Vercel it shipped src/app/globals.css one deployment late: the #996 build served
    // the stylesheet as it was before #996, and the build that reverted #996 served #996's version. Every
    // build now compiles from source.
    turbopackFileSystemCacheForBuild: false,
  },

  // Enable SCSS support
  sassOptions: {
    includePaths: ['./src/assets/scss'],
    silenceDeprecations: ['legacy-js-api', 'import', 'global-builtin', 'color-functions'],
    quietDeps: true,
  },

  // Image optimization configuration
  images: {
    qualities: [75, 95],
    // Every remote image rendered through next/image must match one of these, and /_next/image refuses (400) any
    // other URL. The Google Storage hosts serve every public bucket in the world, so they are pinned to this
    // site's own buckets: otherwise the optimizer would fetch, resize and cache images from anyone's bucket on
    // this site's bill. Bucket names come from the upload routes (bucket.name of the default bucket), the
    // migration scripts' TARGET_BUCKET and the content the live site renders.
    remotePatterns: [
      // Download-token URLs (src/app/api/profile/photo, Firebase console uploads, the home slider portrait).
      {
        protocol: 'https',
        hostname: 'firebasestorage.googleapis.com',
        pathname: '/v0/b/yudai-portfolio.appspot.com/o/**',
      },
      // The legacy blog/hobby bucket that imported hobby items were first stored in (scripts/helloalone-backup.json).
      {
        protocol: 'https',
        hostname: 'firebasestorage.googleapis.com',
        pathname: '/v0/b/yudai-blog.appspot.com/o/**',
      },
      // Public object URLs (src/app/api/image, blog and project images, migrated hobby images).
      {
        protocol: 'https',
        hostname: 'storage.googleapis.com',
        pathname: '/yudai-portfolio.appspot.com/**',
      },
      // Hobby item images and profile images may still point at these (src/lib/profileImage.ts allows them).
      {
        protocol: 'https',
        hostname: 'upload.wikimedia.org',
      },
      // Hobby category covers and items (fish, trains) use picsum placeholders.
      {
        protocol: 'https',
        hostname: 'picsum.photos',
      },
      {
        protocol: 'https',
        hostname: 'cdn.myanimelist.net',
      },
    ],
  },

  // Webpack configuration to suppress source map warnings
  webpack: (config, { isServer: _isServer }) => {
    // Suppress source map warnings from @google-cloud/firestore
    config.ignoreWarnings = [
      { module: /@google-cloud\/firestore/ },
    ];
    return config;
  },

  // Turbopack configuration (Next.js 16+)
  turbopack: {
    rules: {
      // Handle audio files
      '*.mp3': {
        loaders: ['file-loader'],
        as: '*.js',
      },
      '*.wav': {
        loaders: ['file-loader'],
        as: '*.js',
      },
    },
  },

  // Baseline security response headers applied to every route, plus the report-only CSP above.
  async headers() {
    return [
      {
        source: '/img/railway-japan-land.v1.svg',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
        ],
      },
      // Cross-origin isolation for the shogi engine's multi-thread (Lazy SMP)
      // search. Isolation exposes SharedArrayBuffer, which the AI worker uses to
      // share a transposition table across a main + N helper worker threads
      // (see shogiAiWorkerClient.ts). Scoped to /games/shogi only so the rest of
      // the site keeps embedding third-party resources normally.
      //
      // IMPORTANT — the whole-history freeze fix lives here. Under COEP
      // require-corp, a dedicated Worker's OWN script response must assert a
      // compatible embedder policy, or the browser blocks it
      // (net::ERR_BLOCKED_BY_RESPONSE) — CORP:same-origin alone is not enough
      // for the worker top-level script. Without COEP on the worker chunks the
      // AI worker never boots and every search hangs ("AI Thinking..." forever).
      // That was the real cause of the historical freeze (NOT a Lazy SMP
      // deadlock — it reproduced even single-thread). Hence COEP:require-corp on
      // /_next/* below, alongside CORP so the isolated document can embed them.
      {
        source: '/games/shogi',
        headers: [
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
        ],
      },
      {
        // Unlinked, exact-query browser/Worker parity harness. Keep the
        // canonical game page static while giving diagnostics the same
        // cross-origin isolation contract as real play.
        source: '/games/shogi/engine-parity',
        headers: [
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
        ],
      },
      {
        // Next build output: CORP so the isolated document can embed it, and
        // COEP so the AI worker's script chunks (turbopack-worker-*.js) load
        // instead of being blocked (see note above).
        source: '/_next/:path*',
        headers: [
          { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
          { key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' },
        ],
      },
      {
        // Static engine assets fetched by the worker under require-corp.
        source: '/shogi-nnue-weights.bin',
        headers: [{ key: 'Cross-Origin-Resource-Policy', value: 'same-origin' }],
      },
      {
        source: '/shogi-halfkp81-production-weights.bin',
        headers: [{ key: 'Cross-Origin-Resource-Policy', value: 'same-origin' }],
      },
      {
        source: '/shogi-opening-book-v3.bin',
        headers: [{ key: 'Cross-Origin-Resource-Policy', value: 'same-origin' }],
      },
      {
        source: '/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=()' },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
          { key: 'Content-Security-Policy-Report-Only', value: CSP_REPORT_ONLY },
        ],
      },
      {
        // The Tomoshibi build is a Godot HTML5 export served from public/ and shown
        // in a same-origin iframe, so the site-wide X-Frame-Options: DENY below
        // blocks it — DENY refuses framing even by the same site. Without this the
        // page renders its play button and the iframe stays empty (403).
        //
        // frame-ancestors 'self' is the modern equivalent and takes precedence over
        // X-Frame-Options where both are sent; SAMEORIGIN is repeated here for
        // browsers that only read the old header. Nothing else gains framing rights.
        source: '/games/tomoshibi/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
          { key: 'Content-Security-Policy-Report-Only', value: CSP_REPORT_ONLY_SAME_ORIGIN_FRAMING },
        ],
      },
      {
        // index.wasm is the Godot engine template, identical across exports unless the
        // engine version changes. It is NOT content-hashed, though: upgrading Godot
        // replaces this same filename, and a visitor holding a year-old immutable copy
        // would pair an old engine with a new index.pck and fail to boot, with no way
        // to tell them to refresh. Revalidation keeps the win (the 38MB body is not
        // resent while it matches) without that trap.
        source: '/games/tomoshibi/index.wasm',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' },
        ],
      },
    ];
  },
};

export default nextConfig;
