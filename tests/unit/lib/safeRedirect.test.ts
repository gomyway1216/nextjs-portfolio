import { describe, expect, it } from 'vitest';
import { safeRedirectPath } from '@/lib/safeRedirect';

describe('safeRedirectPath', () => {
  it('keeps same-origin paths with their query and hash', () => {
    expect(safeRedirectPath('/admin')).toBe('/admin');
    expect(safeRedirectPath('/games/medal-pusher')).toBe('/games/medal-pusher');
    expect(safeRedirectPath('/projects/abc/edit?tab=2#top')).toBe('/projects/abc/edit?tab=2#top');
    expect(safeRedirectPath('/study/learning/new')).toBe('/study/learning/new');
  });

  it('falls back when nothing usable is given', () => {
    expect(safeRedirectPath(null)).toBe('/');
    expect(safeRedirectPath(undefined)).toBe('/');
    expect(safeRedirectPath('')).toBe('/');
    expect(safeRedirectPath('admin')).toBe('/');
    expect(safeRedirectPath(null, '/blog')).toBe('/blog');
  });

  it.each([
    'https://evil.example/',
    'javascript:alert(1)',
    '//evil.example',
    '/\\evil.example',
    '/\\/evil.example',
    '/\t/evil.example',
    '/\n/evil.example',
    '\\\\evil.example',
    '/.//evil.example',
    '/..//evil.example',
    '/%2e//evil.example',
    '/%2e%2e//evil.example',
    '/a/..//evil.example',
  ])('rejects %j, which leaves the site', (raw) => {
    expect(safeRedirectPath(raw)).toBe('/');
  });

  it('never returns a value the browser would resolve to another origin', () => {
    const origin = 'https://www.meetyudai.com';
    for (const raw of [
      '/a', '/\\evil.example', '/\t/evil.example', '//evil.example', '/%2F/evil.example',
      '/.//evil.example', '/..//evil.example', '/%2e%2e//evil.example', '/a/b/../..//evil.example',
    ]) {
      expect(new URL(safeRedirectPath(raw), origin).origin).toBe(origin);
    }
  });
});
