import { describe, expect, it } from 'vitest';

import { sniffImageType } from '@/lib/imageUpload';

const bytes = (...parts: Array<string | number[]>) =>
  Uint8Array.from(parts.flatMap((part) => (typeof part === 'string' ? [...part].map((c) => c.charCodeAt(0)) : part)));

describe('sniffImageType', () => {
  it.each([
    ['image/jpeg', bytes([0xff, 0xd8, 0xff, 0xdb])],
    ['image/png', bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a])],
    ['image/gif', bytes('GIF89a', [1, 0])],
    ['image/gif', bytes('GIF87a', [1, 0])],
    ['image/webp', bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8L')],
    ['image/avif', bytes([0, 0, 0, 0x1c], 'ftypavif')],
  ])('recognises %s by its leading bytes', (type, data) => {
    expect(sniffImageType(data)).toBe(type);
  });

  it.each([
    ['SVG', bytes('<svg xmlns="http://www.w3.org/2000/svg">')],
    ['HTML', bytes('<!doctype html>')],
    ['HEIC', bytes([0, 0, 0, 0x18], 'ftypheic')],
    ['a RIFF that is not WebP', bytes('RIFF', [0, 0, 0, 0], 'WAVEfmt ')],
    ['too few bytes', bytes([0xff, 0xd8])],
    ['nothing', bytes()],
  ])('does not take %s for an image', (_case, data) => {
    expect(sniffImageType(data)).toBeNull();
  });
});
