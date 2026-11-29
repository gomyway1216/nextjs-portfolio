import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';
import { describe, expect, it } from 'vitest';
import {
  config,
  isAdminRoute,
  isAuthRequired,
  isLegacyBlogPostPath,
  legacyProjectParam,
} from '../../middleware';

describe('middleware admin route matching', () => {
  it('protects the memory preview and nested memory paths', () => {
    expect(isAdminRoute('/memory')).toBe(true);
    expect(isAdminRoute('/memory/candidate-1')).toBe(true);
  });

  it('does not protect unrelated paths that merely share a prefix', () => {
    expect(isAdminRoute('/memory-game')).toBe(false);
    expect(isAdminRoute('/administrator')).toBe(false);
    expect(isAdminRoute('/hobbies-and-more')).toBe(false);
  });
});

describe('legacy project URL detection', () => {
  it('matches a 20-character Firestore id segment', () => {
    expect(legacyProjectParam('/projects/uF6jbN53qdfZBamwsKHF')).toBe('uF6jbN53qdfZBamwsKHF');
  });

  it('ignores slugs, the index, nested admin routes and other lengths', () => {
    expect(legacyProjectParam('/projects/guitar-scale-practice')).toBeNull();
    expect(legacyProjectParam('/projects')).toBeNull();
    expect(legacyProjectParam('/projects/uF6jbN53qdfZBamwsKHF/edit')).toBeNull();
    expect(legacyProjectParam('/projects/uF6jbN53qdfZBamwsKH')).toBeNull();
    expect(legacyProjectParam('/blog/career/uF6jbN53qdfZBamwsKHF')).toBeNull();
  });
});

describe('middleware matcher', () => {
  const runs = (url: string) => unstable_doesMiddlewareMatch({ config, url });
  const actsOn = (pathname: string) =>
    isLegacyBlogPostPath(pathname) ||
    legacyProjectParam(pathname) !== null ||
    isAuthRequired(pathname) ||
    isAdminRoute(pathname);

  const legacyId = 'uF6jbN53qdfZBamwsKHF';
  const actedOn = [
    '/admin',
    '/admin/games',
    '/hobbies',
    '/hobbies/anime',
    '/memory',
    '/memory/candidate-1',
    '/new-project',
    '/new-project/draft',
    '/achievements',
    `/projects/${legacyId}`,
    `/projects/${legacyId}/edit`,
    '/projects/guitar-scale-practice/edit',
    `/blog/career/${legacyId}`,
    `/ja/blog/career/${legacyId}`,
  ];
  const skipped = [
    '/',
    '/blog',
    '/blog/career',
    '/ja/blog',
    '/ja/blog/career',
    '/projects',
    '/games',
    '/games/janken',
    '/games/tomoshibi/index.wasm',
    '/memory-game',
    '/administrator',
    '/img/railway-japan-land.v1.svg',
    '/audio/click.mp3',
    '/shogi-nnue-weights.bin',
    '/robots.txt',
    '/sitemap.xml',
    '/rss.xml',
    '/opengraph-image',
    '/blog/opengraph-image',
    '/tools/settli',
    '/api/post',
    '/_next/static/chunks/app.js',
  ];

  it('covers every path the middleware redirects or protects', () => {
    for (const path of actedOn) {
      expect(actsOn(path), path).toBe(true);
      expect(runs(path), path).toBe(true);
      expect(runs(`${path}?_rsc=abc`), `${path}?_rsc`).toBe(true);
    }
  });

  it('runs for canonical blog post URLs, where the legacy check is a cheap regex miss', () => {
    expect(runs('/blog/career/my-first-post')).toBe(true);
    expect(runs('/ja/blog/career/my-first-post')).toBe(true);
  });

  it('skips paths it would only pass through', () => {
    for (const path of skipped) {
      expect(actsOn(path), path).toBe(false);
      expect(runs(path), path).toBe(false);
    }
  });
});
