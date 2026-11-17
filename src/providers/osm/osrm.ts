import { z } from 'zod/v4';
import osrmTextInstructions from 'osrm-text-instructions';
import { MapsError } from '../../domain/errors.ts';
import type { Point } from '../../domain/geo.ts';
import type { Router, TravelMode } from '../../domain/routing.ts';
import { defineModule } from '../../modules.ts';
import type { Http } from '../../platform/http.ts';

const profiles = { car: 'car', walk: 'foot', bike: 'bike' } as const;
function profileFor(mode: TravelMode): string {
  const profile = profiles[mode as keyof typeof profiles];
  if (!profile) throw new MapsError('invalid_input', `OSRM не поддерживает режим ${mode}.`, { module: 'osrm', hint: 'Используйте car, walk или bike.' });
  return profile;
}
const coordinate = z.tuple([z.number(), z.number()]);
const legSchema = z.object({ distance: z.number(), duration: z.number(), steps: z.array(z.object({ distance: z.number(), duration: z.number(), name: z.string(), maneuver: z.object({ type: z.string() }).passthrough() }).passthrough()) }).passthrough();
const routeSchema = z.object({ code: z.string(), message: z.string().optional(), routes: z.array(z.object({ distance: z.number(), duration: z.number(), geometry: z.object({ coordinates: z.array(coordinate) }).passthrough(), legs: z.array(legSchema) }).passthrough()) }).passthrough();
const matrixSchema = z.object({ code: z.string(), message: z.string().optional(), distances: z.array(z.array(z.number().nullable())), durations: z.array(z.array(z.number().nullable())) }).passthrough();

function mappedError(body: { code: string; message?: string }, module = 'osrm'): MapsError {
  if (body.code === 'NoSegment') {
    const index = Number(/coordinate\s+(\d+)/i.exec(body.message ?? '')?.[1]);
    const pointNumber = Number.isFinite(index) ? index + 1 : 1;
    return new MapsError('no_route', `точка ${pointNumber} дальше 1 км от дорог.`, { module, hint: 'Уточните координаты точки ближе к дороге.' });
  }
  if (body.code === 'NoRoute') return new MapsError('no_route', 'маршрут между точками не найден.', { module, hint: 'Проверьте координаты и доступность дорог между точками.' });
  return new MapsError('provider_unavailable', `OSRM вернул ошибку ${body.code}${body.message ? `: ${body.message}` : '.'}`, { module, hint: 'Проверьте запрос и повторите позже.' });
}

function httpError(_status: number, body: unknown) {
  const parsed = z.object({ code: z.string(), message: z.string().optional() }).safeParse(body);
  if (!parsed.success) return undefined;
  const error = mappedError(parsed.data);
  return { code: error.code, message: error.message, hint: error.hint };
}

function locations(points: Point[]): string { return points.map(({ lon, lat }) => `${lon},${lat}`).join(';'); }
function radiuses(count: number): string { return Array.from({ length: count }, () => '1000').join(';'); }
function pointPath(coordinates: [number, number][]): Point[] { return coordinates.map(([lon, lat]) => ({ lat, lon })); }

export function createOsrm(http: Http, baseUrl: string): Router {
  const instructions = osrmTextInstructions('v5');
  return {
    modes: ['car', 'walk', 'bike'],
    async route({ points, mode, steps }) {
      const base = baseUrl.replace('{profile}', profileFor(mode)).replace(/\/$/, '');
      const url = new URL(`${base}/route/v1/driving/${locations(points)}`);
      url.search = new URLSearchParams({ overview: 'full', geometries: 'geojson', steps: String(steps), radiuses: radiuses(points.length) }).toString();
      const data = await http.json(url, { schema: routeSchema, onError: httpError });
      if (data.code !== 'Ok') throw mappedError(data);
      const route = data.routes[0];
      if (!route) throw new MapsError('provider_unavailable', 'OSRM вернул пустой список маршрутов.', { module: 'osrm', hint: 'Проверьте координаты и повторите запрос.' });
      const legs = route.legs.map((leg, legIndex) => ({
        distanceM: leg.distance, durationS: leg.duration,
        ...(steps ? { steps: leg.steps.map((step) => ({ instruction: instructions.compile('ru', step, { legCount: route.legs.length, legIndex }), distanceM: step.distance, durationS: step.duration })) } : {}),
      }));
      return { distanceM: route.distance, durationS: route.duration, legs, path: pointPath(route.geometry.coordinates) };
    },
    async matrix({ origins, destinations, mode }) {
      const points = [...origins, ...destinations];
      const base = baseUrl.replace('{profile}', profileFor(mode)).replace(/\/$/, '');
      const url = new URL(`${base}/table/v1/driving/${locations(points)}`);
      url.search = new URLSearchParams({ sources: origins.map((_, i) => String(i)).join(';'), destinations: destinations.map((_, i) => String(origins.length + i)).join(';'), annotations: 'distance,duration', radiuses: radiuses(points.length) }).toString();
      const data = await http.json(url, { schema: matrixSchema, onError: httpError });
      if (data.code !== 'Ok') throw mappedError(data);
      return data.distances.map((row, i) => row.map((distance, j) => {
        const duration = data.durations[i]?.[j];
        return distance != null && duration != null ? { distanceM: distance, durationS: duration } : null;
      }));
    },
  };
}

export const osrmModule = defineModule({
  id: 'osrm', attribution: '© участники OpenStreetMap; маршруты — OSRM (FOSSGIS)', provides: ['router'],
  init: ({ setting, http }) => ({ router: createOsrm(http({ minIntervalMs: 1_000 }), setting('OSRM_URL') ?? 'https://routing.openstreetmap.de/routed-{profile}') }),
});
