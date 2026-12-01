import type { Point } from './geo.ts';

export const TRAVEL_MODES = ['car', 'walk', 'bike', 'truck'] as const;
export type TravelMode = (typeof TRAVEL_MODES)[number];

export type Step = { instruction: string; distanceM: number; durationS: number };

/** Path between adjacent route points. steps is present only if requested. */
export type Leg = { distanceM: number; durationS: number; steps?: Step[] };

export type Route = {
  distanceM: number;
  durationS: number;
  legs: Leg[];
  /** Full route line; the agent gets a thinned version, and only on request. */
  path: Point[];
};

/** null — there is no route between these points. */
export type MatrixCell = { distanceM: number; durationS: number } | null;
export type TruckOptions = { weightT?: number };

export type RouteQuery = { points: Point[]; mode: TravelMode; steps: boolean };
export type MatrixQuery = { origins: Point[]; destinations: Point[]; mode: TravelMode; truck?: TruckOptions };

/** Port: router. Implemented by valhalla and osrm. */
export type Router = {
  /** Which modes the module supports; the route and distance_matrix schemas are built from this list. */
  modes: readonly TravelMode[];
  route(query: RouteQuery): Promise<Route>;
  /** matrix[i][j] — from origins[i] to destinations[j]; any size, server limits are handled by the module. */
  matrix(query: MatrixQuery): Promise<MatrixCell[][]>;
};
