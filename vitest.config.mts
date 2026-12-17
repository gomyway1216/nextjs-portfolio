import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import path from 'path';

// Vitest 5's JSON reporter writes to .vitest/json/output.json unless it is
// given an output file or `stdout: true`. The v1r11 gate producer and the
// Stage-A verifiers run the pinned command `npx vitest run <files>
// --reporter=json` (also sealed in the v1r11 plan JSON) and parse its stdout,
// so a JSON reporter without its own output file keeps printing to stdout as
// in Vitest 4. A CLI `--reporter` replaces config `reporters` with empty
// options, so this has to happen after config resolution.
const jsonReporterToStdout: Plugin = {
  name: 'json-reporter-to-stdout',
  configureVitest({ vitest }) {
    vitest.config.reporters = vitest.config.reporters.map((reporter) => {
      if (!Array.isArray(reporter) || reporter[0] !== 'json') return reporter;
      const [name, options] = reporter;
      if ((options as { outputFile?: unknown }).outputFile) return reporter;
      return [name, { ...options, stdout: true }];
    });
  },
};

export default defineConfig({
  plugins: [jsonReporterToStdout],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  test: {
    globals: true,
    // `.tsx` is needed for component render tests (see
    // tests/unit/components/game/Mahjong/tileSvg.test.tsx).
    include: ['tests/unit/**/*.test.ts', 'tests/unit/**/*.test.tsx'],
    exclude: ['node_modules/**', '.next/**', '.claude/**'],
    // Vitest 5 turned clearMocks on by default. Several suites (e.g. the
    // shogi-ai.worker NNUE fetch tests) record mock calls in beforeAll and
    // assert on them in the tests, so keep the Vitest 4 behaviour.
    clearMocks: false,
  },
});
