import type { RemotePattern } from 'next/dist/shared/lib/image-config';

// The remote images this site renders through next/image. next.config.ts turns this list into
// images.remotePatterns (so /_next/image refuses everything else with a 400), and src/lib/profileImage.ts
// accepts a profile image URL only when it matches, so a saved URL can't be one the optimizer refuses.
// Kept free of path aliases and runtime imports: next.config.ts loads it at build time.
//
// The Google Storage hosts serve every public bucket in the world, so they are pinned to this site's own
// buckets. Bucket names come from the upload routes (bucket.name of the default bucket), the migration
// scripts' TARGET_BUCKET and the content the live site renders.
type RemoteImageSource = {
  hostname: string;
  /** Every allowed URL's path starts with this; no prefix means any path on the host. */
  pathPrefix?: string;
};

export const REMOTE_IMAGE_SOURCES: readonly RemoteImageSource[] = [
  // Download-token URLs (src/app/api/profile/photo, Firebase console uploads, the home slider portrait).
  { hostname: 'firebasestorage.googleapis.com', pathPrefix: '/v0/b/yudai-portfolio.appspot.com/o/' },
  // The legacy blog/hobby bucket that imported hobby items were first stored in (scripts/helloalone-backup.json).
  { hostname: 'firebasestorage.googleapis.com', pathPrefix: '/v0/b/yudai-blog.appspot.com/o/' },
  // Public object URLs (src/app/api/image, blog and project images, migrated hobby images).
  { hostname: 'storage.googleapis.com', pathPrefix: '/yudai-portfolio.appspot.com/' },
  // Hobby item images and profile images may still point at these.
  { hostname: 'upload.wikimedia.org' },
  // Hobby category covers and items (fish, trains) use picsum placeholders.
  { hostname: 'picsum.photos' },
  { hostname: 'cdn.myanimelist.net' },
];

export const REMOTE_IMAGE_HOSTS: ReadonlySet<string> = new Set(REMOTE_IMAGE_SOURCES.map(({ hostname }) => hostname));

export const REMOTE_IMAGE_PATTERNS: RemotePattern[] = REMOTE_IMAGE_SOURCES.map(({ hostname, pathPrefix }) => ({
  protocol: 'https',
  hostname,
  ...(pathPrefix ? { pathname: `${pathPrefix}**` } : {}),
}));

/** Whether next/image (with REMOTE_IMAGE_PATTERNS) would load this URL. */
export function isAllowedRemoteImageUrl(url: URL): boolean {
  if (url.protocol !== 'https:' || url.port !== '') return false;
  return REMOTE_IMAGE_SOURCES.some(
    ({ hostname, pathPrefix }) => url.hostname === hostname && (!pathPrefix || url.pathname.startsWith(pathPrefix)),
  );
}
