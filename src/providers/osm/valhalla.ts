import * as z from 'zod/v4';
import type { Point } from '../../domain/geo.ts';
import type { MatrixCell, Router, TravelMode } from '../../domain/routing.ts';
import { defineModule } from '../../modules.ts';
import type { ErrorMapper, Http } from '../../platform/http.ts';
import { decodePolyline6 } from './polyline.ts';

const COSTING: Record<TravelMode, string> = { car: 'auto', walk: 'pedestrian', bike: 'bicycle', truck: 'truck' };

/**
 * Привязка точки к дороге (DESIGN.md 4.5). search_cutoff — жёсткий предел: без него Valhalla
 * молча ведёт маршрут к дороге за сотни километров. radius — мягкий: без него велосипедный
 * маршрут от Красной площади не строится.
 */
const location = ({ lat, lon }: Point) => ({ lat, lon, radius: 200, search_cutoff: 1_000 });

const summarySchema = z.object({ length: z.number(), time: z.number() }); // length — км, т. к. units=kilometers
const routeSchema = z.object({
  trip: z.object({
    summary: summarySchema,
    legs: z.array(
      z.object({
        summary: summarySchema,
        shape: z.string(),
        maneuvers: z.array(z.object({ instruction: z.string(), length: z.number(), time: z.number() })).optional(),
      }),
    ),
  }),
});
const matrixSchema = z.object({
  sources_to_targets: z.array(z.array(z.object({ distance: z.number().nullable(), time: z.number().nullable() }))),
});

const ERRORS: Record<number, ReturnType<ErrorMapper>> = {
  442: { code: 'no_route', message: 'маршрут между точками не найден.', hint: 'Проверьте координаты и доступность дорог между точками.' },
  171: { code: 'no_route', message: 'одна из точек дальше 1 км от дорог.', hint: 'Уточните координаты точки ближе к дороге.' },
  154: { code: 'too_far', message: 'маршрут длиннее 1500 км — предел Valhalla.', hint: 'Разбейте маршрут на участки короче 1500 км.' },
};
const onError: ErrorMapper = (_status, body) => {
  const parsed = z.object({ error_code: z.number() }).safeParse(body);
  return parsed.success ? ERRORS[parsed.data.error_code] : undefined;
};

const meters = (km: number) => Math.round(km * 1_000);

export function createValhalla(http: Http, baseUrl: string): Router {
  // Путь без ведущего «/», иначе new URL отбросит путь из адреса своего сервера (https://host/valhalla/).
  const endpoint = (path: string) => new URL(path, baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);

  return {
    modes: ['car', 'walk', 'bike', 'truck'],

    async route({ points, mode, steps }) {
      const body = {
        locations: points.map(location),
        costing: COSTING[mode],
        units: 'kilometers',
        ...(steps ? { directions_options: { language: 'ru-RU' } } : { directions_type: 'none' }),
      };
      const { trip } = await http.json(endpoint('route'), { schema: routeSchema, body, onError });

      const legs = trip.legs.map((leg) => ({
        distanceM: meters(leg.summary.length),
        durationS: Math.round(leg.summary.time),
        ...(steps && {
          steps: (leg.maneuvers ?? []).map((m) => ({ instruction: m.instruction, distanceM: meters(m.length), durationS: Math.round(m.time) })),
        }),
      }));
      // Участки стыкуются: последняя точка одного — первая точка следующего.
      const path = trip.legs.flatMap((leg, i) => decodePolyline6(leg.shape).slice(i === 0 ? 0 : 1));

      return { distanceM: meters(trip.summary.length), durationS: Math.round(trip.summary.time), legs, path };
    },

    async matrix({ origins, destinations, mode }) {
      const body = { sources: origins.map(location), targets: destinations.map(location), costing: COSTING[mode], units: 'kilometers' };
      const data = await http.json(endpoint('sources_to_targets'), { schema: matrixSchema, body, onError });
      return data.sources_to_targets.map((row) =>
        row.map((cell): MatrixCell =>
          cell.distance === null || cell.time === null ? null : { distanceM: meters(cell.distance), durationS: Math.round(cell.time) },
        ),
      );
    },
  };
}

export const valhallaModule = defineModule({
  id: 'valhalla',
  attribution: '© участники OpenStreetMap; маршруты — Valhalla (FOSSGIS)',
  provides: ['router'],
  init: ({ setting, http }) => ({
    // Правило FOSSGIS: не чаще запроса в секунду.
    router: createValhalla(http({ minIntervalMs: 1_000 }), setting('VALHALLA_URL') ?? 'https://valhalla1.openstreetmap.de'),
  }),
});
