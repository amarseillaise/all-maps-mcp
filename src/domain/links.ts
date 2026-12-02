import type { Point } from './geo.ts';

export const LINK_MODES = ['car', 'transit', 'walk', 'bike'] as const;
export type LinkMode = (typeof LINK_MODES)[number];

/** Port: map links for the browser. Needs no network and no keys. */
export type Links = {
  /** The most points one route link takes, depot and every stop included; a longer route is cut with routeParts. */
  maxRoutePoints: number;
  point(query: { point: Point; zoom: number; traffic: boolean }): string;
  search(query: { text: string; near?: Point; zoom?: number; traffic: boolean }): string;
  /** One link for at most maxRoutePoints points; more is a bug in the caller and throws. */
  route(query: { points: Point[]; mode: LinkMode }): string;
};

/** A consecutive part of a route: inclusive indices into the route's points. */
export type RoutePart = { from: number; to: number };

/**
 * Cuts a route of `count` points into consecutive parts of at most `maxPerPart` points.
 * Each next part starts at the last point of the previous one, so the driver continues from where the last link ended.
 * Greedy: every part but the last is full.
 */
export function routeParts(count: number, maxPerPart: number): RoutePart[] {
  if (!Number.isInteger(maxPerPart) || maxPerPart < 2) throw new Error(`В части маршрута нужно хотя бы 2 точки, получено ${maxPerPart}`);
  if (!Number.isInteger(count) || count < 2) throw new Error(`В маршруте нужно хотя бы 2 точки, получено ${count}`);
  const parts: RoutePart[] = [];
  for (let from = 0; from < count - 1; from += maxPerPart - 1) {
    parts.push({ from, to: Math.min(from + maxPerPart - 1, count - 1) });
  }
  return parts;
}
