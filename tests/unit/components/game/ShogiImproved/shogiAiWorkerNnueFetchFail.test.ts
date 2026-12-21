/**
 * Fallback path: when the NNUE weights fetch fails at worker startup, the
 * worker must keep answering moves on the V3 evaluation exactly as before
 * (requirement: fetch failure silently falls back to the current behavior).
 *
 * Also covers the delivery hardening added after the 2026-08-25 production
 * incident, where the 94.7MB weights asset returned 503 from the CDN and the
 * one-shot fetch gave up permanently and silently:
 *   - the fetch is RETRIED with backoff before giving up, and
 *   - the terminal outcome is REPORTED to the page as `nnueWeightsStatus`,
 *     so a silent strength regression becomes an observable event.
 *
 * Separate file from the success-path test on purpose — the loaded/enabled
 * flags live at wasmEngine module scope and vitest isolates modules per file.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { GenerateMovesImproved } from '@/components/game/ShogiImproved/GenerateMovesImproved';
import { InitialPositionImproved } from '@/components/game/ShogiImproved/InitialPositionImproved';
import type { KyokumenImproved } from '@/components/game/ShogiImproved/KyokumenImproved';
import { SFU } from '@/components/game/ShogiImproved/types';

type PostedMessage = {
  type: string;
  id?: number;
  move?: unknown;
  message?: string;
  scoreCp?: number;
  depth?: number;
  searchPath?: string;
  status?: string;
  attempts?: number;
  elapsedMs?: number;
  httpStatus?: number;
  errorMessage?: string;
};

const WEIGHTS_URL = '/shogi-halfkp81-production-weights.bin';
const weightsFetchCount = () =>
  startupFetchCalls.filter((call) => String(call[0]) === WEIGHTS_URL).length;
const terminalStatus = () => posted.find((m) => m.type === 'nnueWeightsStatus');

const posted: PostedMessage[] = [];
const scope = {
  postMessage: (msg: PostedMessage) => posted.push(msg),
  onmessage: null as ((event: { data: unknown }) => void) | null,
};

let nnue: { isNnueWeightsLoaded: () => boolean; isNnueEnabled: () => boolean };
// The fetch calls made while the worker started up, copied at the end of
// beforeAll: clearMocks empties fetchMock.mock.calls before every test.
let startupFetchCalls: unknown[][] = [];

function serialize(k: KyokumenImproved) {
  const board: number[] = new Array(81);
  let idx = 0;
  for (let suji = 1; suji <= 9; suji++) {
    for (let dan = 1; dan <= 9; dan++) {
      board[idx++] = k.ban[(suji << 4) + dan];
    }
  }
  return { board, hand: [...k.hand], teban: k.teban };
}

function send(msg: unknown): void {
  expect(scope.onmessage).toBeTypeOf('function');
  scope.onmessage!({ data: msg });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
  const fetchMock = vi.fn(async (..._args: unknown[]) => {
    throw new TypeError('network down (test)');
  });
  vi.stubGlobal('fetch', fetchMock);
  (globalThis as Record<string, unknown>).self = scope;

  await import('@/components/game/ShogiImproved/shogi-ai.worker');
  nnue = await import('@/components/game/ShogiImproved/wasmEngine');

  // The startup fetch now retries with exponential backoff, so settling takes
  // seconds rather than a tick. Wait for the worker's terminal report.
  for (let i = 0; i < 600 && !terminalStatus(); i++) await sleep(25);
  startupFetchCalls = [...fetchMock.mock.calls];
}, 30_000);

afterAll(() => {
  send({ type: 'clearTT' }); // stop any ponder loop
  delete (globalThis as Record<string, unknown>).self;
  vi.unstubAllGlobals();
});

describe('shogi-ai.worker NNUE fetch failure', () => {
  it('attempted the weights fetch at startup', () => {
    expect(startupFetchCalls).toContainEqual([WEIGHTS_URL, expect.anything()]);
  });

  it('retried the failing fetch several times before giving up', () => {
    // The incident case (a transient CDN 503) is fixed by retrying at all; the
    // exact count is the worker's MAX_ATTEMPTS, asserted as "more than once".
    expect(weightsFetchCount()).toBeGreaterThan(1);
  });

  it('reported the terminal failure to the page instead of failing silently', () => {
    const status = terminalStatus();
    expect(status).toBeDefined();
    expect(status!.status).toBe('unavailable');
    expect(status!.attempts).toBe(weightsFetchCount());
    expect(status!.errorMessage).toContain('network down (test)');
  });

  it('still answers a medium bestMove on the V3 path', () => {
    const k = InitialPositionImproved.createInitialPosition();
    // A nonstandard hand makes the initial board hash definitively out of book
    // while retaining a quiet, legal search position.
    k.hand[SFU] = 3;
    k.initAll();
    send({ type: 'bestMove', id: 201, position: serialize(k), difficulty: 'medium', tesu: 60 });

    const res = posted.find((m) => m.type === 'bestMoveResult' && m.id === 201);
    expect(res).toBeDefined();
    const move = res!.move as { koma: number; from: number; to: number; promote: boolean };
    expect(move).not.toBeNull();
    const legal = GenerateMovesImproved.generateLegalMoves(k);
    expect(
      legal.some((m) => m.koma === move.koma && m.from === move.from && m.to === move.to && m.promote === move.promote)
    ).toBe(true);
    expect(res!.searchPath).toBe('wasm');
    expect(res!.scoreCp).toEqual(expect.any(Number));
    expect(res!.depth).toBeGreaterThan(0);

    // NNUE must never have turned on.
    expect(nnue.isNnueWeightsLoaded()).toBe(false);
    expect(nnue.isNnueEnabled()).toBe(false);
  }, 15_000);
});
