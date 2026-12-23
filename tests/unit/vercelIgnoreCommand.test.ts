import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { ignoreCommand } from '../../vercel.json';

it('skips only a confirmed non-site diff and builds when the previous commit is unavailable', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'vercel-ignore-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const status = (previous: string) => spawnSync('sh', ['-c', ignoreCommand], {
    cwd, env: { ...process.env, VERCEL_GIT_PREVIOUS_SHA: previous },
  }).status;
  try {
    git('init', '-q');
    const commit = () => git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      'commit', '-q', '--no-gpg-sign', '--allow-empty', '-m', 'fixture');
    commit();
    const base = git('rev-parse', 'HEAD');
    mkdirSync(join(cwd, 'docs'));
    writeFileSync(join(cwd, 'docs', 'guide.md'), 'guide');
    git('add', 'docs');
    commit();
    expect(status(base)).toBe(0);
    expect(status('')).toBe(1);
    expect(status('a'.repeat(40))).toBe(1);

    writeFileSync(join(cwd, 'index.html'), 'site');
    git('add', 'index.html');
    commit();
    expect(status(base)).toBe(1);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
