import { describe, expect, it } from 'vitest';
import { safeRedirectPath } from '@/lib/safeRedirect';

describe('safeRedirectPath', () => {
  it('keeps a same-origin path with its query and hash', () => {
    expect(safeRedirectPath('/admin')).toBe('/admin');
    expect(safeRedirectPath('/games/medal-pusher?tab=floor#top')).toBe('/games/medal-pusher?tab=floor#top');
    expect(safeRedirectPath('/study/learning/new')).toBe('/study/learning/new');
  });

  it.each([
    ['protocol-relative', '//evil.example'],
    ['backslash', '/\\evil.example'],
    ['double backslash', '/\\\\evil.example'],
    ['tab', '/\t/evil.example'],
    ['newline', '/\n/evil.example'],
    ['absolute', 'https://evil.example/'],
    ['scheme', 'javascript:alert(1)'],
    ['relative', 'admin'],
  ])('falls back for a %s value', (_label, value) => {
    expect(safeRedirectPath(value)).toBe('/');
  });

  it('falls back when there is no value, to the given fallback', () => {
    expect(safeRedirectPath(null)).toBe('/');
    expect(safeRedirectPath(undefined, '/games')).toBe('/games');
    expect(safeRedirectPath('', '/games')).toBe('/games');
  });
});
