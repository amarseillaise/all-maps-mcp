import type { Point } from './geo.ts';

export const TRAVEL_MODES = ['car', 'walk', 'bike', 'truck'] as const;
export type TravelMode = (typeof TRAVEL_MODES)[number];

export type Step = { instruction: string; distanceM: number; durationS: number };

/** Путь между соседними точками маршрута. steps есть, только если их запросили. */
export type Leg = { distanceM: number; durationS: number; steps?: Step[] };

export type Route = {
  distanceM: number;
  durationS: number;
  legs: Leg[];
  /** Полная линия маршрута; агенту отдаётся прореженной и только по запросу. */
  path: Point[];
};

/** null — между этими точками маршрута нет. */
export type MatrixCell = { distanceM: number; durationS: number } | null;

export type RouteQuery = { points: Point[]; mode: TravelMode; steps: boolean };
export type MatrixQuery = { origins: Point[]; destinations: Point[]; mode: TravelMode };

/** Порт: маршрутизатор. Реализуют valhalla и osrm. */
export type Router = {
  /** Какие режимы умеет модуль; из списка строится схема route и distance_matrix. */
  modes: readonly TravelMode[];
  route(query: RouteQuery): Promise<Route>;
  /** matrix[i][j] — от origins[i] до destinations[j]. */
  matrix(query: MatrixQuery): Promise<MatrixCell[][]>;
};
