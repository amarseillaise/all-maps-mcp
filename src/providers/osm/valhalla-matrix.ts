import * as z from 'zod/v4';
import { MapsError } from '../../domain/errors.ts';
import { distanceMeters, type Point } from '../../domain/geo.ts';
import type { MatrixCell, MatrixQuery } from '../../domain/routing.ts';
import type { Http } from '../../platform/http.ts';
import { COSTING, matrixLocation, meters, onError, summarySchema } from './valhalla-common.ts';

/** 10 × 10 = 100 cells: the most the public server accepts in one matrix request (error 150 above that). */
export const BLOCK = 10;

/**
 * The public server rejects a whole matrix request if any pair in it is farther than 150 km in a straight line
 * (error 154). Such pairs go to /route; 10 km of margin for different distance formulas and snapping.
 */
export const MAX_PAIR_KM = 140;

const matrixSchema = z.object({
  sources_to_targets: z.array(z.array(z.object({ distance: z.number().nullable(), time: z.number().nullable() }))),
});
// One entry per requested location, in the same order; no edges means no road within search_cutoff.
const locateSchema = z.array(z.object({ edges: z.array(z.unknown()).nullable().optional() }));
const routeSchema = z.object({ trip: z.object({ summary: summarySchema }) });

type Block = { sources: number[]; targets: number[] };
type Endpoint = (path: string) => URL;
type Costing = { costing: string; costing_options?: { truck: { weight: number } } };

const same = (a: Point, b: Point) => a.lat === b.lat && a.lon === b.lon;
const tooFar = (a: Point, b: Point) => distanceMeters(a, b) > MAX_PAIR_KM * 1_000;
const range = (from: number, count: number) => Array.from({ length: count }, (_, k) => from + k);

/**
 * Splits a matrix into requests the public server accepts: blocks of up to 10 × 10, and single /route requests
 * for pairs too far apart for a matrix. A block that has such a pair is split into rows without it; a row skips
 * a target with the same coordinates as its source, since that cell is 0 anyway.
 */
export function planMatrix(origins: Point[], destinations: Point[]): { blocks: Block[]; pairs: [number, number][] } {
  const blocks: Block[] = [];
  const pairs: [number, number][] = [];
  const far = (i: number, j: number) => tooFar(origins[i]!, destinations[j]!);

  for (let o = 0; o < origins.length; o += BLOCK) {
    for (let d = 0; d < destinations.length; d += BLOCK) {
      const sources = range(o, Math.min(BLOCK, origins.length - o));
      const targets = range(d, Math.min(BLOCK, destinations.length - d));
      if (!sources.some((i) => targets.some((j) => far(i, j)))) {
        blocks.push({ sources, targets });
        continue;
      }
      for (const i of sources) {
        const near = targets.filter((j) => !far(i, j) && !same(origins[i]!, destinations[j]!));
        if (near.length > 0) blocks.push({ sources: [i], targets: near });
        for (const j of targets) if (far(i, j)) pairs.push([i, j]);
      }
    }
  }
  return { blocks, pairs };
}

/**
 * A matrix of any size from the public Valhalla. Requests go one after another: /locate, blocks, far pairs, refills;
 * the module's http keeps one request per second for the whole process.
 */
export async function matrixOf(http: Http, endpoint: Endpoint, query: MatrixQuery, log: (line: string) => void): Promise<MatrixCell[][]> {
  const { origins, destinations, mode, truck } = query;
  const costing: Costing = {
    costing: COSTING[mode],
    ...(mode === 'truck' && truck?.weightT !== undefined ? { costing_options: { truck: { weight: truck.weightT } } } : {}),
  };
  await requireRoads(http, endpoint, [...origins, ...destinations], costing);

  const cells: MatrixCell[][] = origins.map((from) => destinations.map((to) => (same(from, to) ? { distanceM: 0, durationS: 0 } : null)));
  const plan = planMatrix(origins, destinations);
  for (const block of plan.blocks) {
    const body = {
      sources: block.sources.map((i) => matrixLocation(origins[i]!)),
      targets: block.targets.map((j) => matrixLocation(destinations[j]!)),
      ...costing,
      units: 'kilometers',
    };
    const data = await http.json(endpoint('sources_to_targets'), { schema: matrixSchema, body, onError });
    const rows = data.sources_to_targets;
    if (rows.length !== block.sources.length || rows.some((row) => row.length !== block.targets.length)) {
      throw new MapsError('provider_unavailable', 'размер ответа матрицы не совпал с запросом.', { module: 'valhalla' });
    }
    rows.forEach((row, s) =>
      row.forEach((cell, t) => {
        const [i, j] = [block.sources[s]!, block.targets[t]!];
        if (cell.distance !== null && cell.time !== null && cells[i]![j] === null) {
          cells[i]![j] = { distanceM: meters(cell.distance), durationS: Math.round(cell.time) };
        }
      }),
    );
  }

  const route = (i: number, j: number) => routeCell(http, endpoint, origins[i]!, destinations[j]!, costing);
  for (const [i, j] of plan.pairs) cells[i]![j] = await route(i, j);

  // The one approved exception to "no fallbacks": the public server's matrix algorithm (costmatrix) misses some
  // pairs that /route builds with the same engine and costing, and on pairs it does answer the two agree to
  // a second. A missed cell is asked again from /route, and every such refill is logged, always.
  for (const block of plan.blocks) {
    for (const i of block.sources) {
      for (const j of block.targets) {
        if (cells[i]![j] !== null) continue;
        const cell = await route(i, j);
        cells[i]![j] = cell;
        const found = cell ? `${cell.durationS} с, ${(cell.distanceM / 1_000).toFixed(1).replace('.', ',')} км` : 'пути нет';
        log(`матрица не нашла путь ${coords(origins[i]!)} → ${coords(destinations[j]!)}; /route: ${found} (известный дефект матрицы публичной Valhalla)`);
      }
    }
  }
  return cells;
}

/** /locate names every point without a road within 1 km; a matrix with such a point only fails as a whole (error 170). */
async function requireRoads(http: Http, endpoint: Endpoint, points: Point[], costing: Costing): Promise<void> {
  const distinct = points.filter((point, k) => points.findIndex((other) => same(point, other)) === k);
  const body = { locations: distinct.map(matrixLocation), ...costing, verbose: false };
  const located = await http.json(endpoint('locate'), { schema: locateSchema, body, onError });
  if (located.length !== distinct.length) {
    throw new MapsError('provider_unavailable', 'размер ответа /locate не совпал с запросом.', { module: 'valhalla' });
  }
  const offRoad = distinct.filter((_, k) => !located[k]?.edges?.length);
  if (offRoad.length > 0) {
    throw new MapsError('no_route', 'точка дальше 1 км от дорог.', { module: 'valhalla', hint: 'Уточните координаты точки ближе к дороге.', points: offRoad });
  }
}

/** One pair through /route. no_route (no path, unconnected regions) leaves the cell empty; other errors propagate. */
async function routeCell(http: Http, endpoint: Endpoint, from: Point, to: Point, costing: Costing): Promise<MatrixCell> {
  const body = { locations: [matrixLocation(from), matrixLocation(to)], ...costing, units: 'kilometers', directions_type: 'none' };
  try {
    const { trip } = await http.json(endpoint('route'), { schema: routeSchema, body, onError });
    return { distanceM: meters(trip.summary.length), durationS: Math.round(trip.summary.time) };
  } catch (error) {
    if (error instanceof MapsError && error.code === 'no_route') return null;
    throw error;
  }
}

const coords = ({ lat, lon }: Point) => `${lat.toFixed(6)},${lon.toFixed(6)}`;
