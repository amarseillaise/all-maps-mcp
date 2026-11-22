import osrmTextInstructions from 'osrm-text-instructions';
import * as z from 'zod/v4';
import { MapsError } from '../../domain/errors.ts';
import type { Point } from '../../domain/geo.ts';
import type { MatrixCell, Router, TravelMode } from '../../domain/routing.ts';
import { defineModule } from '../../modules.ts';
import type { ErrorInfo, ErrorMapper, Http } from '../../platform/http.ts';

/** FOSSGIS server profiles; they have no truck profile. */
const PROFILE: Partial<Record<TravelMode, string>> = { car: 'car', walk: 'foot', bike: 'bike' };

/** Hard limit on snapping a point to a road: without it OSRM routes to a road 22 km away. */
const SNAP_RADIUS_M = 1_000;

// A route step is a looseObject: the instructions library needs the whole step (maneuver.modifier,
// name, rotary_name, etc.), and a plain zod schema would strip those fields.
const stepSchema = z.looseObject({ distance: z.number(), duration: z.number(), maneuver: z.looseObject({ type: z.string() }) });
const routeSchema = z.object({
  code: z.string(),
  routes: z.array(
    z.object({
      distance: z.number(),
      duration: z.number(),
      geometry: z.object({ coordinates: z.array(z.tuple([z.number(), z.number()])) }), // [longitude, latitude]
      legs: z.array(z.object({ distance: z.number(), duration: z.number(), steps: z.array(stepSchema) })),
    }),
  ),
});
const tableSchema = z.object({
  code: z.string(),
  distances: z.array(z.array(z.number().nullable())),
  durations: z.array(z.array(z.number().nullable())),
});
const failureSchema = z.object({ code: z.string(), message: z.string().optional() });

/** How to name a point in an error: its number in the route, or "from/to" in the matrix. */
type PointLabel = (index: number) => string;

function failure({ code, message }: z.infer<typeof failureSchema>, label: PointLabel): ErrorInfo {
  if (code === 'NoSegment') {
    // OSRM writes "Could not find a matching segment for coordinate K", where K counts from zero.
    const index = Number(/coordinate (\d+)/.exec(message ?? '')?.[1]);
    const which = Number.isInteger(index) ? label(index) : 'одна из точек';
    return { code: 'no_route', message: `${which} дальше 1 км от дорог.`, hint: 'Уточните координаты точки ближе к дороге.' };
  }
  if (code === 'NoRoute') {
    return { code: 'no_route', message: 'маршрут между точками не найден.', hint: 'Проверьте координаты и доступность дорог между точками.' };
  }
  return { code: 'provider_unavailable', message: `OSRM вернул ошибку ${code}${message ? `: ${message}` : ''}.`, hint: 'Повторите запрос позже.' };
}

const onErrorWith =
  (label: PointLabel): ErrorMapper =>
  (_status, body) => {
    const parsed = failureSchema.safeParse(body);
    return parsed.success ? failure(parsed.data, label) : undefined;
  };

/** OSRM may reply with HTTP 200 and an error code in the body. */
function ensureOk(body: { code: string }, label: PointLabel): void {
  if (body.code !== 'Ok') {
    const info = failure(body, label);
    throw new MapsError(info.code, info.message, { module: 'osrm', hint: info.hint });
  }
}

const coordinates = (points: Point[]) => points.map(({ lat, lon }) => `${lon},${lat}`).join(';'); // OSRM: longitude, latitude
const radiuses = (count: number) => Array(count).fill(SNAP_RADIUS_M).join(';');

export function createOsrm(http: Http, urlTemplate: string): Router {
  const instructions = osrmTextInstructions('v5');
  const endpoint = (mode: TravelMode, service: 'route' | 'table', points: Point[]) => {
    const profile = PROFILE[mode];
    if (!profile) throw new Error(`OSRM не поддерживает режим ${mode}; схема инструмента не должна была его пропустить`);
    return new URL(`${urlTemplate.replace('{profile}', profile).replace(/\/$/, '')}/${service}/v1/driving/${coordinates(points)}`);
  };

  return {
    modes: ['car', 'walk', 'bike'],

    async route({ points, mode, steps }) {
      const url = endpoint(mode, 'route', points);
      url.search = new URLSearchParams({ overview: 'full', geometries: 'geojson', steps: String(steps), radiuses: radiuses(points.length) }).toString();
      const label: PointLabel = (i) => `точка ${i + 1}`;
      const data = await http.json(url, { schema: routeSchema, onError: onErrorWith(label) });
      ensureOk(data, label);
      const [route] = data.routes;
      if (!route) throw new MapsError('no_route', 'маршрут между точками не найден.', { module: 'osrm' });

      const legs = route.legs.map((leg, legIndex) => ({
        distanceM: Math.round(leg.distance),
        durationS: Math.round(leg.duration),
        ...(steps && {
          steps: leg.steps.map((step) => ({
            instruction: instructions.compile('ru', step, { legCount: route.legs.length, legIndex }),
            distanceM: Math.round(step.distance),
            durationS: Math.round(step.duration),
          })),
        }),
      }));
      const path = route.geometry.coordinates.map(([lon, lat]) => ({ lat, lon }));
      return { distanceM: Math.round(route.distance), durationS: Math.round(route.duration), legs, path };
    },

    async matrix({ origins, destinations, mode }) {
      // All points go in one list: origins first, then destinations; sources and destinations are indexes into it.
      const url = endpoint(mode, 'table', [...origins, ...destinations]);
      url.search = new URLSearchParams({
        sources: origins.map((_, i) => i).join(';'),
        destinations: destinations.map((_, i) => origins.length + i).join(';'),
        annotations: 'distance,duration',
        radiuses: radiuses(origins.length + destinations.length),
      }).toString();
      const label: PointLabel = (i) => (i < origins.length ? `точка «откуда» ${i + 1}` : `точка «куда» ${i - origins.length + 1}`);
      const data = await http.json(url, { schema: tableSchema, onError: onErrorWith(label) });
      ensureOk(data, label);

      return data.distances.map((row, i) =>
        row.map((distance, j): MatrixCell => {
          const duration = data.durations[i]?.[j] ?? null;
          return distance === null || duration === null ? null : { distanceM: Math.round(distance), durationS: Math.round(duration) };
        }),
      );
    },
  };
}

export const osrmModule = defineModule({
  id: 'osrm',
  attribution: '© участники OpenStreetMap; маршруты — OSRM (FOSSGIS)',
  provides: ['router'],
  init: ({ setting, http }) => ({
    // FOSSGIS rule: no more than one request per second.
    router: createOsrm(http({ minIntervalMs: 1_000 }), setting('OSRM_URL') ?? 'https://routing.openstreetmap.de/routed-{profile}'),
  }),
});
