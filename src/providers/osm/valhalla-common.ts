import * as z from 'zod/v4';
import type { Point } from '../../domain/geo.ts';
import type { TravelMode } from '../../domain/routing.ts';
import type { ErrorMapper } from '../../platform/http.ts';

// What valhalla.ts (routes) and valhalla-matrix.ts (matrices) send and how they read errors: one place for both.

export const COSTING: Record<TravelMode, string> = { car: 'auto', walk: 'pedestrian', bike: 'bicycle', truck: 'truck' };

/**
 * Snapping a point to a road. search_cutoff is a hard limit: without it Valhalla
 * silently routes to a road hundreds of kilometers away. radius is soft: without it, a bicycle
 * route from Red Square cannot be built.
 */
export const location = ({ lat, lon }: Point) => ({ lat, lon, radius: 200, search_cutoff: 1_000 });

/** length is in km, since every request sets units=kilometers. */
export const summarySchema = z.object({ length: z.number(), time: z.number() });

export const meters = (km: number) => Math.round(km * 1_000);

const ERRORS: Record<number, ReturnType<ErrorMapper>> = {
  442: { code: 'no_route', message: 'маршрут между точками не найден.', hint: 'Проверьте координаты и доступность дорог между точками.' },
  171: { code: 'no_route', message: 'одна из точек дальше 1 км от дорог.', hint: 'Уточните координаты точки ближе к дороге.' },
  170: { code: 'no_route', message: 'точки в несвязанных частях дорожной сети.', hint: 'Проверьте точки: между ними может быть остров без моста.' },
  154: { code: 'too_far', message: 'маршрут длиннее 1500 км — предел Valhalla.', hint: 'Разбейте маршрут на участки короче 1500 км.' },
};

export const onError: ErrorMapper = (_status, body) => {
  const parsed = z.object({ error_code: z.number() }).safeParse(body);
  return parsed.success ? ERRORS[parsed.data.error_code] : undefined;
};
