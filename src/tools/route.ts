import * as z from 'zod/v4';
import { downsample } from '../domain/geo.ts';
import { distanceText, durationText } from './format.ts';
import { travelModeSchema } from './modes.ts';
import { defineTool, pointSchema } from './tool.ts';

/** Vertex limit of a line in Yandex Static API: the path for static_map is no longer than that. */
const PATH_POINTS = 100;

const output = z.object({
  distance_m: z.number(),
  duration_s: z.number(),
  traffic_aware: z.literal(false).describe('Время — без учёта пробок'),
  legs: z.array(
    z.object({
      distance_m: z.number(),
      duration_s: z.number(),
      steps: z.array(z.object({ instruction: z.string(), distance_m: z.number(), duration_s: z.number() })).optional(),
    }),
  ),
  path: z.array(pointSchema).optional().describe(`Линия маршрута, до ${PATH_POINTS} точек`),
});

export const routeTool = defineTool('route', 'router', (tool, router) => {
  tool.register(
    {
      title: 'Построить маршрут',
      description:
        'Маршрут между точками: расстояние, время, по запросу — пошаговые инструкции на русском. Принимает только координаты — сначала geocode. Пробок и общественного транспорта здесь нет: для них — route_links. Пример: points [{ lat: 55.7539, lon: 37.6208 }, { lat: 55.8263, lon: 37.6377 }], mode «walk».',
      input: z.object({
        points: z.array(pointSchema).min(2).max(10).describe('Старт, промежуточные точки и финиш — от 2 до 10'),
        mode: travelModeSchema(tool.module, router.modes),
        steps: z.boolean().default(false).describe('true — добавить пошаговые инструкции'),
        geometry: z.boolean().default(false).describe('true — вернуть линию маршрута (path), например для static_map'),
      }),
      output,
    },
    async ({ points, mode, steps, geometry }) => {
      const route = await router.route({ points, mode, steps });
      const legs = route.legs.map((leg) => ({
        distance_m: leg.distanceM,
        duration_s: leg.durationS,
        ...(steps && { steps: (leg.steps ?? []).map((s) => ({ instruction: s.instruction, distance_m: s.distanceM, duration_s: s.durationS })) }),
      }));

      const lines = [`${distanceText(route.distanceM)}, ${durationText(route.durationS)}, без учёта пробок`];
      legs.forEach((leg, i) => {
        lines.push(`Участок ${i + 1}: ${distanceText(leg.distance_m)}, ${durationText(leg.duration_s)}`);
        leg.steps?.forEach((s, j) => lines.push(`${j + 1}. ${s.instruction} — ${distanceText(s.distance_m)}, ${durationText(s.duration_s)}`));
      });

      return {
        data: {
          distance_m: route.distanceM,
          duration_s: route.durationS,
          traffic_aware: false as const,
          legs,
          ...(geometry && { path: downsample(route.path, PATH_POINTS) }),
        },
        text: lines.join('\n'),
      };
    },
  );
});
