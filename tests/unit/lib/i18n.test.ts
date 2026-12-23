import { describe, expect, it } from 'vitest';

import { createI18nInstance } from '@/lib/i18n';

describe('createI18nInstance', () => {
  it('initializes synchronously in the requested language', () => {
    const english = createI18nInstance('en');
    const japanese = createI18nInstance('ja');

    expect(english.isInitialized).toBe(true);
    expect(japanese.isInitialized).toBe(true);
    expect(english.t('home.hero.greeting')).toBe('Hello, my name is');
    expect(japanese.t('home.hero.greeting')).toBe('こんにちは、私は');
  });

  it.each(['en', 'ja'] as const)('renders the Atlas profile in %s', (lang) => {
    const { t } = createI18nInstance(lang);
    expect(t('home.hero.description')).toContain('Atlas HQ');
    expect(t('home.impact.metrics.annual.label')).toContain(lang === 'ja' ? '融資' : 'credit');
    expect(t('home.impact.metrics.coverage.value')).toContain('75,000');
    expect(t('home.about.biographyText')).toContain('Personal Memory');
  });

  it('keeps concurrent render instances isolated', async () => {
    const english = createI18nInstance('en');
    const japanese = createI18nInstance('ja');

    await english.changeLanguage('ja');
    await english.changeLanguage('en');

    expect(english.language).toBe('en');
    expect(japanese.language).toBe('ja');
  });
});
