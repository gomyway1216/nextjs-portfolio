import { describe, expect, it } from 'vitest';

import { isSupportedProfileImageUrl, normalizeProfileImageUrl } from '@/lib/profileImage';

describe('normalizeProfileImageUrl', () => {
  it.each(['/images/profile.jpg', '/profile_image2.jpg?v=2', '/assets/me%20photo.png'])('keeps the local path %s', (path) => {
    expect(normalizeProfileImageUrl(path)).toBe(path);
  });

  it('keeps an https image on an allowed host', () => {
    const url = 'https://firebasestorage.googleapis.com/v0/b/yudai-portfolio.appspot.com/o/p.jpg?alt=media';
    expect(normalizeProfileImageUrl(url)).toBe(url);
  });

  it.each(['/\\evil.example/p.png', '//evil.example/p.png', '/.//evil.example/p.png', '\\\\evil.example/p.png', '/\t/evil.example/p.png'])(
    'refuses %j, which loads from another host or a protocol-relative path',
    (value) => {
      expect(() => normalizeProfileImageUrl(value)).toThrow();
      expect(isSupportedProfileImageUrl(value)).toBe(false);
    },
  );

  it('still refuses hosts off the list and plain http', () => {
    expect(() => normalizeProfileImageUrl('https://evil.example/p.png')).toThrow(/not supported/);
    expect(() => normalizeProfileImageUrl('http://storage.googleapis.com/b/p.png')).toThrow(/HTTPS/);
  });
});
