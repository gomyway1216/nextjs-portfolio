import { describe, expect, it } from 'vitest';

import { excerpt } from '@/lib/blog/postExcerpt';

describe('blog excerpts', () => {
  it('keeps bilingual text and decodes entities inside nested HTML', () => {
    const body = '<p><strong>決済</strong> &amp; lending</p><p>Apply <em>online</em>.</p>';
    expect(excerpt(body)).toBe('決済 & lending Apply online.');
  });
});
