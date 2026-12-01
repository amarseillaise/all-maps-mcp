import { describe, expect, test } from 'bun:test';
import type { Point } from '../src/domain/geo.ts';
import { createHttp, type Fetch } from '../src/platform/http.ts';
import { createValhalla } from '../src/providers/osm/valhalla.ts';
import { planMatrix } from '../src/providers/osm/valhalla-matrix.ts';

// The same points as scripts/record-fixtures.ts.
const TVER = { lat: 56.8587, lon: 35.9176 };
const M11 = { lat: 56.2037142, lon: 36.8238464 };
const RED_SQUARE = { lat: 55.7539, lon: 37.6208 };
const RYBINSK = { lat: 58.0485, lon: 38.8584 };
const RESERVOIR = { lat: 58.45, lon: 38.35 };

type Recorded = { status: number; body: unknown };
const fixture = async (name: string) => (await Bun.file(`${import.meta.dir}/fixtures/valhalla/${name}.json`).json()) as Recorded;

/** A Valhalla stub that answers each request with the fixture recorded for exactly that request. */
function recordedValhalla(pick: (path: string, body: Record<string, unknown>) => Recorded) {
  const calls: { path: string; body: Record<string, unknown> }[] = [];
  const logs: string[] = [];
  const fetch: Fetch = async (url, init) => {
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    const path = url.pathname.replace(/^\//, '');
    calls.push({ path, body });
    const { status, body: answer } = pick(path, body);
    return Response.json(answer, { status });
  };
  const router = createValhalla(createHttp({ module: 'valhalla', userAgent: 'test', fetch }), 'https://valhalla.test', (line) => logs.push(line));
  return { router, calls, logs };
}

const firstLocation = (body: Record<string, unknown>) => (body.locations as Point[])[0]!;
const isAt = (a: Point, b: Point) => a.lat === b.lat && a.lon === b.lon;

describe('planMatrix', () => {
  test('31 points in two clusters ~185 km apart: no long pair in a block, blocks up to 100 cells, each pair once', () => {
    const points = Array.from({ length: 31 }, (_, i) => (i < 16 ? { lat: 55 + i * 0.001, lon: 37 } : { lat: 56.6 + i * 0.001, lon: 35.9 }));
    const plan = planMatrix(points, points);
    const coverage = new Map<string, number>();
    const cover = (i: number, j: number) => coverage.set(`${i},${j}`, (coverage.get(`${i},${j}`) ?? 0) + 1);
    for (const block of plan.blocks) {
      expect(block.sources.length * block.targets.length).toBeLessThanOrEqual(100);
      for (const i of block.sources) for (const j of block.targets) cover(i, j);
    }
    for (const [i, j] of plan.pairs) cover(i, j);
    for (let i = 0; i < 31; i++) {
      for (let j = 0; j < 31; j++) {
        const count = coverage.get(`${i},${j}`) ?? 0;
        // A point to itself is 0 and may be skipped; every other pair is requested exactly once.
        if (i === j) expect(count).toBeLessThanOrEqual(1);
        else expect(count).toBe(1);
        const longPair = i < 16 !== j < 16;
        expect(plan.pairs.some(([a, b]) => a === i && b === j)).toBe(longPair);
      }
    }
  });

  test('nearby points — one block; a far pair — /route only', () => {
    expect(planMatrix([TVER, M11], [TVER, M11])).toEqual({ blocks: [{ sources: [0, 1], targets: [0, 1] }], pairs: [] });
    expect(planMatrix([RED_SQUARE, TVER], [RED_SQUARE, TVER])).toEqual({ blocks: [], pairs: [[0, 1], [1, 0]] });
  });
});

describe('Valhalla matrix executor', () => {
  test('cells the matrix misses are rebuilt from /route, one log line each', async () => {
    const [locate, matrix, forward, reverse] = await Promise.all(
      ['truck-locate-tver-m11', 'truck-matrix-tver-m11', 'truck-route-tver-m11', 'truck-route-m11-tver'].map(fixture),
    );
    const valhalla = recordedValhalla((path, body) =>
      path === 'locate' ? locate! : path === 'sources_to_targets' ? matrix! : isAt(firstLocation(body), TVER) ? forward! : reverse!,
    );
    const cells = await valhalla.router.matrix({ origins: [TVER, M11], destinations: [TVER, M11], mode: 'truck', truck: { weightT: 10 } });

    // The recorded matrix misses both directions of this pair.
    expect(cells[0]?.[1]).toEqual({ distanceM: 120445, durationS: 6006 });
    expect(cells[1]?.[0]).toEqual({ distanceM: 101099, durationS: 4944 });
    expect(valhalla.calls.map((call) => call.path)).toEqual(['locate', 'sources_to_targets', 'route', 'route']);
    expect(firstLocation(valhalla.calls[2]!.body)).toMatchObject(TVER);
    expect(valhalla.logs).toEqual([
      'матрица не нашла путь 56.858700,35.917600 → 56.203714,36.823846; /route: 6006 с, 120,4 км (известный дефект матрицы публичной Valhalla)',
      'матрица не нашла путь 56.203714,36.823846 → 56.858700,35.917600; /route: 4944 с, 101,1 км (известный дефект матрицы публичной Valhalla)',
    ]);
    for (const call of valhalla.calls) expect(call.body).toMatchObject({ costing: 'truck', costing_options: { truck: { weight: 10 } } });
    // No snapping radius in matrix work: with it the matrix jumped to the opposite carriageway of a highway.
    for (const call of valhalla.calls) {
      const locations = (call.body.locations ?? call.body.sources) as Record<string, unknown>[];
      expect(locations[0]).toMatchObject({ search_cutoff: 1000 });
      expect(locations[0]).not.toHaveProperty('radius');
    }
  });

  test('a pair farther than the matrix limit goes to /route both ways, without a matrix request and without a log', async () => {
    const [locate, there, back] = await Promise.all(['truck-locate-redsquare-tver', 'truck-route-redsquare-tver', 'truck-route-tver-redsquare'].map(fixture));
    const valhalla = recordedValhalla((path, body) => (path === 'locate' ? locate! : isAt(firstLocation(body), RED_SQUARE) ? there! : back!));
    const cells = await valhalla.router.matrix({ origins: [RED_SQUARE, TVER], destinations: [RED_SQUARE, TVER], mode: 'truck', truck: { weightT: 10 } });

    expect(cells[0]?.[1]?.durationS).toBe(10541);
    expect(cells[1]?.[0]?.durationS).toBe(10753);
    expect(cells[0]?.[0]).toEqual({ distanceM: 0, durationS: 0 });
    expect(valhalla.calls.map((call) => call.path)).toEqual(['locate', 'route', 'route']);
    expect(valhalla.logs).toEqual([]);
  });

  test('a point with no road within 1 km is named before any matrix request', async () => {
    const locate = await fixture('truck-locate-water');
    const valhalla = recordedValhalla(() => locate);
    const matrix = valhalla.router.matrix({ origins: [RYBINSK, RESERVOIR], destinations: [RYBINSK, RESERVOIR], mode: 'truck', truck: { weightT: 10 } });
    await expect(matrix).rejects.toMatchObject({ code: 'no_route', points: [RESERVOIR] });
    expect(valhalla.calls.map((call) => call.path)).toEqual(['locate']);
  });

  test('error 170 from the matrix is no_route', async () => {
    // The recorded 170 came from a matrix with the reservoir point: only its error text matters here.
    const [locate, unconnected] = await Promise.all(['truck-locate-tver-m11', 'truck-matrix-unconnected'].map(fixture));
    const valhalla = recordedValhalla((path) => (path === 'locate' ? locate! : unconnected!));
    const matrix = valhalla.router.matrix({ origins: [TVER, M11], destinations: [TVER, M11], mode: 'truck', truck: { weightT: 10 } });
    await expect(matrix).rejects.toMatchObject({ code: 'no_route', message: 'точки в несвязанных частях дорожной сети.' });
  });

  test('a matrix answer of a different size than asked is a provider error, not a silent gap', async () => {
    const [locate, matrix] = await Promise.all(['truck-locate-tver-m11', 'truck-matrix-tver-m11'].map(fixture));
    const valhalla = recordedValhalla((path) => (path === 'locate' ? locate! : matrix!));
    // Asked 2 × 1, the recorded answer is 2 × 2.
    const cells = valhalla.router.matrix({ origins: [TVER, M11], destinations: [TVER], mode: 'truck', truck: { weightT: 10 } });
    await expect(cells).rejects.toMatchObject({ code: 'provider_unavailable' });
  });
});
