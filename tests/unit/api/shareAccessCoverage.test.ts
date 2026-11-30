import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';
import { describe, expect, it } from 'vitest';

// Every kaimono/settli route handler that touches a list or group must go
// through the shared access helper. A new route.ts (or a new method in an
// existing one) fails here until it calls the helper or is added to the
// exemptions below with a reason.

const API_ROOT = join(process.cwd(), 'src/app/api');
const ROOTS = ['kaimono', 'settli'];
const HELPER_CALLS = ['checkShareAccess(', 'requireShareCreator(', 'hasShareAccess('];
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

// "<route dir relative to src/app/api>:<METHOD>" → why no list/group check applies.
const EXEMPT: Record<string, string> = {
  'kaimono/history:GET': "the caller's own history rows (auth required)",
  'kaimono/frequent-items:GET': "the caller's own frequent items (auth required)",
  'kaimono/recurring:GET': "the caller's own recurring items (auth required)",
  'kaimono/recurring:POST': "creates a recurring item for the caller (auth required)",
  'kaimono/recurring/[itemId]:PUT': "the caller's own recurring item (auth + owner check)",
  'kaimono/recurring/[itemId]:DELETE': "the caller's own recurring item (auth + owner check)",
  'kaimono/recurring/due:GET': "the caller's own recurring items (auth required)",
  'kaimono/lists:POST': 'creates a new list',
  'kaimono/lists/[listId]/verify:POST': 'is the passcode check itself',
  'settli/history:GET': "the caller's own history rows (auth required)",
  'settli/exchange-rates:GET': 'public exchange rates, no group involved',
  'settli/groups:POST': 'creates a new group',
  'settli/groups/[groupId]/verify:POST': 'is the passcode check itself',
};

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return routeFiles(full);
    return name === 'route.ts' ? [full] : [];
  });
}

// Split a route file into its exported handlers, and collect module-local
// functions that call the helper so a handler may delegate to one of them.
function handlers(source: string): Record<string, string> {
  const starts = METHODS.flatMap((method) => {
    const match = new RegExp(`export const ${method}\\s*=`).exec(source);
    return match ? [{ method, index: match.index }] : [];
  }).sort((a, b) => a.index - b.index);
  return Object.fromEntries(
    starts.map(({ method, index }, i) => [method, source.slice(index, starts[i + 1]?.index ?? source.length)]),
  );
}

function localGuards(source: string): string[] {
  const names: string[] = [];
  const re = /^(?:async )?function (\w+)\(([\s\S]*?)^}/gm;
  for (let m = re.exec(source); m; m = re.exec(source)) {
    if (HELPER_CALLS.some((call) => m![2].includes(call))) names.push(`${m[1]}(`);
  }
  return names;
}

const files = ROOTS.flatMap((root) => routeFiles(join(API_ROOT, root)));
const cases = files.flatMap((file) => {
  const source = readFileSync(file, 'utf8');
  const dir = relative(API_ROOT, file).replace(/\/route\.ts$/, '');
  return Object.entries(handlers(source)).map(([method, body]) => ({
    key: `${dir}:${method}`,
    source,
    body,
  }));
});

describe('kaimono/settli routes all use the share access helper', () => {
  it('finds the route handlers', () => {
    expect(files.length).toBeGreaterThanOrEqual(25);
    expect(cases.length).toBeGreaterThanOrEqual(35);
  });

  it.each(cases.map((c) => [c.key, c] as const))('%s', (key, { source, body }) => {
    if (EXEMPT[key]) return;
    expect(source, `${key} must import the share access helper`).toMatch(
      /from '@\/app\/api\/_lib\/shareAccess'/,
    );
    const accepted = [...HELPER_CALLS, ...localGuards(source)];
    expect(
      accepted.some((call) => body.includes(call)),
      `${key} must call checkShareAccess / requireShareCreator / hasShareAccess`,
    ).toBe(true);
  });

  it('has no stale exemptions', () => {
    const keys = new Set(cases.map((c) => c.key));
    expect(Object.keys(EXEMPT).filter((key) => !keys.has(key))).toEqual([]);
  });
});
