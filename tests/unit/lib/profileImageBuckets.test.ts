import { describe, expect, it } from 'vitest';
import { hasRemoteMatch } from 'next/dist/shared/lib/match-remote-pattern';
import nextConfig from '../../../next.config';
import { isAllowedRemoteImageUrl, REMOTE_IMAGE_PATTERNS } from '@/lib/imageRemotePatterns';
import { isSupportedProfileImageUrl, normalizeProfileImageUrl } from '@/lib/profileImage';

// The profile image currently stored on the live site (token shortened).
const LIVE_PROFILE_IMAGE =
  'https://firebasestorage.googleapis.com/v0/b/yudai-portfolio.appspot.com/o/profile%2Fprofile-photo-1780462423351.jpg?alt=media&token=8bbde799';

const ALLOWED = [
  LIVE_PROFILE_IMAGE,
  'https://firebasestorage.googleapis.com/v0/b/yudai-blog.appspot.com/o/anime%2Fdragon-ball.jpg?alt=media&token=1',
  'https://storage.googleapis.com/yudai-portfolio.appspot.com/profile/photo.jpg',
  'https://picsum.photos/seed/me/400/400',
  'https://upload.wikimedia.org/wikipedia/commons/a/a9/Example.jpg',
  'https://cdn.myanimelist.net/images/anime/1/1.jpg',
];

const REFUSED_BUCKETS = [
  'https://storage.googleapis.com/other-bucket/avatar.png',
  'https://storage.googleapis.com/yudai-portfolio.appspot.com.evil/avatar.png',
  'https://firebasestorage.googleapis.com/v0/b/example-bucket/o/p.jpg?alt=media',
  'https://firebasestorage.googleapis.com/v0/b/yudai-portfolio.appspot.com.evil/o/p.jpg',
  'https://firebasestorage.googleapis.com/v0/b/yudai-portfolio.appspot.com/o/../../other.appspot.com/o/p.jpg',
];

describe('shared remote image rules', () => {
  it('are the patterns next.config.ts gives next/image', () => {
    expect(nextConfig.images?.remotePatterns).toBe(REMOTE_IMAGE_PATTERNS);
  });

  it.each([...ALLOWED, ...REFUSED_BUCKETS, 'https://example.com/x.png', 'http://picsum.photos/seed/x/1/1'])(
    'agree with Next\'s own matcher on %s',
    (href) => {
      const url = new URL(href);
      expect(isAllowedRemoteImageUrl(url)).toBe(hasRemoteMatch([], REMOTE_IMAGE_PATTERNS, url));
    },
  );
});

describe('profile image URLs', () => {
  it.each(ALLOWED)('accepts %s', (href) => {
    expect(normalizeProfileImageUrl(href)).toBe(href);
    expect(isSupportedProfileImageUrl(href)).toBe(true);
  });

  it.each(REFUSED_BUCKETS)('refuses %s on save, and treats a stored copy as unsupported so the fallback shows', (href) => {
    expect(() => normalizeProfileImageUrl(href)).toThrow(/storage buckets/);
    expect(isSupportedProfileImageUrl(href)).toBe(false);
  });
});
