import * as z from 'zod/v4';
import { distanceMeters, type Point } from '../../domain/geo.ts';
import { MapsError } from '../../domain/errors.ts';
import type { MatrixCell, MatrixQuery, TravelMode } from '../../domain/routing.ts';
import type { Http, ErrorMapper } from '../../platform/http.ts';

// Public Valhalla accepts at most 100 source-target pairs in one matrix call.
export const BLOCK = 10;
// Keep 10 km below the server's 150 km straight-line cutoff for formula and snapping differences.
export const MAX_PAIR_KM = 140;
const COSTING: Record<TravelMode, string> = { car: 'auto', walk: 'pedestrian', bike: 'bicycle', truck: 'truck' };
const location = ({ lat, lon }: Point) => ({ lat, lon, radius: 200, search_cutoff: 1_000 });
const matrixSchema = z.object({ sources_to_targets: z.array(z.array(z.object({ distance: z.number().nullable(), time: z.number().nullable() }))) });
const locateSchema = z.array(z.object({ edges: z.array(z.unknown()).optional() }).passthrough());
const routeSchema = z.object({ trip: z.object({ summary: z.object({ length: z.number(), time: z.number() }) }) });
const errorMapper: ErrorMapper = (_status, body) => {
  const parsed = z.object({ error_code: z.number() }).safeParse(body);
  if (!parsed.success) return undefined;
  if (parsed.data.error_code === 442) return { code: 'no_route', message: 'маршрут между точками не найден.', hint: 'Проверьте координаты и доступность дорог между точками.' };
  if (parsed.data.error_code === 170) return { code: 'no_route', message: 'точки в несвязанных частях дорожной сети.', hint: 'Проверьте точки: между ними может быть остров без моста.' };
  if (parsed.data.error_code === 154) return { code: 'too_far', message: 'маршрут длиннее 1500 км — предел Valhalla.', hint: 'Разбейте маршрут на участки короче 1500 км.' };
  if (parsed.data.error_code === 171) return { code: 'no_route', message: 'одна из точек дальше 1 км от дорог.', hint: 'Уточните координаты точки ближе к дороге.' };
  return undefined;
};
const km = (a: Point, b: Point) => distanceMeters(a, b) / 1_000;
const same = (a: Point, b: Point) => a.lat === b.lat && a.lon === b.lon;

export function planMatrix(origins: Point[], destinations: Point[]): { blocks: { sources: number[]; targets: number[] }[]; pairs: [number, number][] } {
  const blocks: { sources: number[]; targets: number[] }[] = [];
  const pairs: [number, number][] = [];
  for (let oi = 0; oi < origins.length; oi += BLOCK) for (let di = 0; di < destinations.length; di += BLOCK) {
    const sources = Array.from({ length: Math.min(BLOCK, origins.length - oi) }, (_, k) => oi + k);
    const targets = Array.from({ length: Math.min(BLOCK, destinations.length - di) }, (_, k) => di + k);
    if (sources.every((i) => targets.every((j) => km(origins[i]!, destinations[j]!) <= MAX_PAIR_KM))) blocks.push({ sources, targets });
    else for (const i of sources) {
      const near = targets.filter((j) => km(origins[i]!, destinations[j]!) <= MAX_PAIR_KM);
      if (near.length) blocks.push({ sources: [i], targets: near });
      for (const j of targets) if (!same(origins[i]!, destinations[j]!) && km(origins[i]!, destinations[j]!) > MAX_PAIR_KM) pairs.push([i, j]);
    }
  }
  return { blocks, pairs };
}

export async function matrixOf(http: Http, endpoint: (path: string) => URL, query: MatrixQuery, log: (line: string) => void): Promise<MatrixCell[][]> {
  const { origins, destinations, mode, truck } = query;
  const points = [...origins, ...destinations].filter((point, index, all) => all.findIndex((other) => same(point, other)) === index);
  const costingOptions = mode === 'truck' && truck?.weightT !== undefined ? { truck: { weight: truck.weightT } } : undefined;
  const extra = costingOptions ? { costing_options: costingOptions } : {};
  const located = await http.json(endpoint('locate'), { schema: locateSchema, body: { locations: points.map(location), costing: COSTING[mode], ...extra, verbose: false }, onError: errorMapper });
  const unconnected = points.filter((_, i) => !located[i]?.edges?.length);
  if (unconnected.length) throw new MapsError('no_route', 'точка дальше 1 км от дорог.', { module: 'valhalla', hint: 'Уточните координаты точки ближе к дороге.', points: unconnected });

  const result: MatrixCell[][] = origins.map(() => destinations.map(() => null));
  const plan = planMatrix(origins, destinations);
  for (const block of plan.blocks) {
    const data = await http.json(endpoint('sources_to_targets'), { schema: matrixSchema, body: { sources: block.sources.map((i) => location(origins[i]!)), targets: block.targets.map((j) => location(destinations[j]!)), costing: COSTING[mode], ...extra, units: 'kilometers' }, onError: errorMapper });
    data.sources_to_targets.forEach((row, si) => row.forEach((cell, ti) => {
      const i = block.sources[si]; const j = block.targets[ti];
      if (i !== undefined && j !== undefined && cell.distance !== null && cell.time !== null) result[i]![j] = { distanceM: Math.round(cell.distance * 1_000), durationS: Math.round(cell.time) };
    }));
  }
  for (const [i, j] of plan.pairs) result[i]![j] = await routeCell(http, endpoint, origins[i]!, destinations[j]!, mode, extra);
  for (let i = 0; i < origins.length; i++) for (let j = 0; j < destinations.length; j++) {
    if (same(origins[i]!, destinations[j]!)) result[i]![j] = { distanceM: 0, durationS: 0 };
    else if (result[i]![j] === null && plan.blocks.some((b) => b.sources.includes(i) && b.targets.includes(j))) {
      const cell = await routeCell(http, endpoint, origins[i]!, destinations[j]!, mode, extra);
      result[i]![j] = cell;
      log(`матрица не нашла путь ${fmt(origins[i]!)} → ${fmt(destinations[j]!)}; /route: ${cell ? `${cell.durationS} с, ${(cell.distanceM / 1_000).toFixed(1).replace('.', ',')} км` : 'пути нет'} (известный дефект матрицы публичной Valhalla)`);
    }
  }
  return result;
}

async function routeCell(http: Http, endpoint: (path: string) => URL, from: Point, to: Point, mode: TravelMode, extra: object): Promise<MatrixCell> {
  try {
    const { trip } = await http.json(endpoint('route'), { schema: routeSchema, body: { locations: [location(from), location(to)], costing: COSTING[mode], ...extra, units: 'kilometers', directions_type: 'none' }, onError: errorMapper });
    return { distanceM: Math.round(trip.summary.length * 1_000), durationS: Math.round(trip.summary.time) };
  } catch (error) {
    if (error instanceof MapsError && error.code === 'no_route' && error.message === 'маршрут между точками не найден.') return null;
    throw error;
  }
}
const fmt = ({ lat, lon }: Point) => `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
