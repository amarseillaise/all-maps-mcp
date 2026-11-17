import { z } from 'zod/v4';
import { MapsError } from '../../domain/errors.ts';
import type { Point } from '../../domain/geo.ts';
import type { Router, TravelMode } from '../../domain/routing.ts';
import { defineModule } from '../../modules.ts';
import type { Http } from '../../platform/http.ts';

const modes = { car: 'auto', walk: 'pedestrian', bike: 'bicycle', truck: 'truck' } as const;
const locationSchema = z.object({ lat: z.number(), lon: z.number(), radius: z.number().optional(), search_cutoff: z.number().optional() });
const summarySchema = z.object({ length: z.number(), time: z.number() });
const maneuverSchema = z.object({ instruction: z.string(), length: z.number(), time: z.number() });
const routeSchema = z.object({ trip: z.object({ summary: summarySchema, legs: z.array(z.object({ summary: summarySchema, maneuvers: z.array(maneuverSchema).optional(), shape: z.string() })) }) });
const matrixSchema = z.object({ sources_to_targets: z.array(z.array(z.object({ distance: z.number().nullable(), time: z.number().nullable() }).passthrough().nullable())) });
const errorSchema = z.object({ error_code: z.number().optional() }).passthrough();

type EncodedError = z.infer<typeof errorSchema>;
const errorFor = (_status: number, body: unknown) => {
  const result = errorSchema.safeParse(body);
  if (!result.success) return undefined;
  const errors: Record<number, { code: 'no_route' | 'too_far'; message: string; hint: string }> = {
    442: { code: 'no_route', message: 'маршрут между точками не найден.', hint: 'Проверьте координаты и доступность дорог между точками.' },
    171: { code: 'no_route', message: 'точка дальше 1 км от дорог.', hint: 'Уточните координаты точки ближе к дороге.' },
    154: { code: 'too_far', message: 'маршрут длиннее 1500 км — предел Valhalla.', hint: 'Разбейте маршрут на более короткие участки.' },
  };
  return errors[(result.data as EncodedError).error_code ?? -1];
};

function decodePolyline(encoded: string): Point[] {
  let index = 0, lat = 0, lon = 0;
  const points: Point[] = [];
  const read = () => {
    let result = 0, shift = 0, byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index <= encoded.length);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (index < encoded.length) {
    lat += read(); lon += read();
    points.push({ lat: lat / 1_000_000, lon: lon / 1_000_000 });
  }
  return points;
}

export function createValhalla(http: Http, baseUrl: string): Router {
  const endpoint = (path: string) => new URL(path, `${baseUrl.replace(/\/$/, '')}/`);
  const locations = (points: Point[]) => points.map(({ lat, lon }) => ({ lat, lon, radius: 200, search_cutoff: 1000 }));
  return {
    modes: ['car', 'walk', 'bike', 'truck'],
    async route({ points, mode, steps }) {
      const body = { locations: locations(points), costing: modes[mode], units: 'kilometers', ...(steps ? { directions_options: { language: 'ru-RU' } } : { directions_type: 'none' }) };
      const data = await http.json(endpoint('/route'), { schema: routeSchema, body, onError: errorFor });
      const legs = data.trip.legs.map((leg) => ({ distanceM: leg.summary.length * 1000, durationS: leg.summary.time, ...(steps ? { steps: (leg.maneuvers ?? []).map((step) => ({ instruction: step.instruction, distanceM: step.length * 1000, durationS: step.time })) } : {}) }));
      const path = data.trip.legs.reduce<Point[]>((result, leg) => {
        const segment = decodePolyline(leg.shape);
        const overlaps = result.at(-1)?.lat === segment[0]?.lat && result.at(-1)?.lon === segment[0]?.lon;
        result.push(...(overlaps ? segment.slice(1) : segment));
        return result;
      }, []);
      return { distanceM: data.trip.summary.length * 1000, durationS: data.trip.summary.time, legs, path };
    },
    async matrix({ origins, destinations, mode }) {
      const data = await http.json(endpoint('/sources_to_targets'), { schema: matrixSchema, body: { sources: locations(origins), targets: locations(destinations), costing: modes[mode], units: 'kilometers' }, onError: errorFor });
      return data.sources_to_targets.map((row) => row.map((cell) => cell?.distance != null && cell.time != null ? { distanceM: cell.distance * 1000, durationS: cell.time } : null));
    },
  };
}

export const valhallaModule = defineModule({
  id: 'valhalla', attribution: '© участники OpenStreetMap; маршруты — Valhalla (FOSSGIS)', provides: ['router'],
  init: ({ setting, http }) => ({ router: createValhalla(http({ minIntervalMs: 1_000 }), setting('VALHALLA_URL') ?? 'https://valhalla1.openstreetmap.de') }),
});
