import * as z from 'zod/v4';
import { downsample } from '../domain/geo.ts';
import { defineTool, handle, pointSchema, READ_ONLY, sourceFields } from './tool.ts';

const distanceText = (meters: number) =>
  meters < 1_000 ? `${Math.round(meters)} м` : `${(meters / 1_000).toFixed(1).replace('.', ',')} км`;

const durationText = (seconds: number) => {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} мин`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours} ч ${remainder} мин` : `${hours} ч`;
};

export const routeTool = defineTool('route', 'router', (server, { module, port }) => {
  if (!port.modes.includes('car')) throw new Error(`Модуль ${module.id} не объявил обязательный режим car`);
  server.registerTool(
    'route',
    {
      description:
        'Маршрут по координатам. Сначала получите координаты адресов через geocode. Пробок здесь нет; для маршрута с пробками или общественного транспорта используйте maps_link. Пример: точки от Москвы до Твери.',
      inputSchema: z.object({
        points: z.array(pointSchema).min(2).max(10).describe('От 2 до 10 точек: старт, промежуточные и финиш.'),
        mode: z.enum([...port.modes]).default('car').describe('Режим, например car, walk или bike.'),
        steps: z.boolean().default(false).describe('Добавить пошаговые инструкции; по умолчанию false.'),
        geometry: z.boolean().default(false).describe('Вернуть линию маршрута для static_map; по умолчанию false.'),
      }),
      outputSchema: z.object({
        distance_m: z.number(),
        duration_s: z.number(),
        traffic_aware: z.literal(false),
        legs: z.array(z.object({
          distance_m: z.number(),
          duration_s: z.number(),
          steps: z.array(z.object({ instruction: z.string(), distance_m: z.number(), duration_s: z.number() })).optional(),
        })),
        path: z.array(pointSchema).optional(),
        ...sourceFields,
      }),
      annotations: READ_ONLY,
    },
    handle(module, async ({ points, mode, steps, geometry }) => {
      const route = await port.route({ points, mode, steps });
      const legs = route.legs.map((leg) => ({
        distance_m: leg.distanceM,
        duration_s: leg.durationS,
        ...(steps ? { steps: (leg.steps ?? []).map((step) => ({
          instruction: step.instruction,
          distance_m: step.distanceM,
          duration_s: step.durationS,
        })) } : {}),
      }));
      const data = {
        distance_m: route.distanceM,
        duration_s: route.durationS,
        traffic_aware: false as const,
        legs,
        ...(geometry ? { path: downsample(route.path, 100) } : {}),
      };
      const summary = `${distanceText(route.distanceM)}, ${durationText(route.durationS)}, без учёта пробок`;
      const text = [summary, ...legs.map((leg, index) => {
        const lines = [`Участок ${index + 1}: ${distanceText(leg.distance_m)}, ${durationText(leg.duration_s)}`];
        leg.steps?.forEach((step, stepIndex) => lines.push(`${stepIndex + 1}. ${step.instruction} — ${distanceText(step.distance_m)}, ${durationText(step.duration_s)}`));
        return lines.join('\n');
      })].join('\n');
      return { data, text };
    }),
  );
});
