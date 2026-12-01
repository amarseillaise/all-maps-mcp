import * as z from 'zod/v4';
import type { Router } from '../../domain/routing.ts';
import { defineModule } from '../../modules.ts';
import type { Http } from '../../platform/http.ts';
import { decodePolyline6 } from './polyline.ts';
import { COSTING, location, meters, onError, summarySchema } from './valhalla-common.ts';
import { matrixOf } from './valhalla-matrix.ts';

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

export function createValhalla(http: Http, baseUrl: string, log: (line: string) => void): Router {
  // The path has no leading "/", otherwise new URL would drop the path from the address of your own server (https://host/valhalla/).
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
      // Legs join up: the last point of one is the first point of the next.
      const path = trip.legs.flatMap((leg, i) => decodePolyline6(leg.shape).slice(i === 0 ? 0 : 1));

      return { distanceM: meters(trip.summary.length), durationS: Math.round(trip.summary.time), legs, path };
    },

    matrix: (query) => matrixOf(http, endpoint, query, log),
  };
}

export const valhallaModule = defineModule({
  id: 'valhalla',
  attribution: '© участники OpenStreetMap; маршруты — Valhalla (FOSSGIS)',
  provides: ['router'],
  init: ({ setting, http, log }) => ({
    // FOSSGIS rule: no more than one request per second.
    router: createValhalla(http({ minIntervalMs: 1_000 }), setting('VALHALLA_URL') ?? 'https://valhalla1.openstreetmap.de', log),
  }),
});
