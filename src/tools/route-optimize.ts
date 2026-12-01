import * as z from 'zod/v4';
import { MapsError } from '../domain/errors.ts';
import type { Point } from '../domain/geo.ts';
import type { MatrixCell } from '../domain/routing.ts';
import { solveTour } from '../platform/tsp.ts';
import { distanceText, durationText } from './format.ts';
import { travelModeSchema } from './modes.ts';
import { defineTool, pointSchema } from './tool.ts';

/** The depot's name in legs and point_ids; a point may not use it. */
const DEPOT = 'depot';

const output = z.object({
  order: z.array(z.string()).describe('id всех точек в порядке объезда, без депо'),
  legs: z
    .array(z.object({ from: z.string(), to: z.string(), distance_m: z.number().int(), duration_s: z.number().int() }))
    .describe('Все отрезки, включая депо → первая точка и последняя точка → депо'),
  total: z.object({ distance_m: z.number().int(), duration_s: z.number().int() }),
  optimal: z.literal(true).describe('Порядок доказанно оптимален по времени в пути'),
});

const truckSchema = z
  .object({ weight_t: z.number().positive().max(100).describe('Масса в тоннах, например 10') })
  .describe('Параметры грузовика; только с mode «truck»');

export const routeOptimizeTool = defineTool('route_optimize', 'router', (tool, router) => {
  // Truck parameters are in the schema only if the module routes trucks: the caller sees only what works.
  const withTruck = router.modes.includes('truck');
  tool.register(
    {
      title: 'Оптимальный порядок объезда',
      description:
        'Точный оптимальный порядок объезда по времени в пути без пробок: депо — начало и конец, от 1 до 30 точек. ' +
        'Только запускает расчёт и сразу возвращает task_id: на публичном сервере он идёт до ~2–3 минут, дольше, чем ждут прокси и клиенты. ' +
        'Результат — порядок, все отрезки и итог — приходит из task_status: вызовите его с этим task_id через несколько секунд и повторяйте, пока статус working. ' +
        'Ошибки во входных данных (повтор id, id «depot», truck без mode «truck») возвращаются сразу, расчёт при этом не создаётся. ' +
        'Пример: depot { lat: 55.7539, lon: 37.6208 }, points [{ id: "a", lat: 55.8263, lon: 37.6377 }, { id: "b", lat: 55.7298, lon: 37.601 }]' +
        (withTruck ? ', mode «truck», truck { weight_t: 10 }.' : '.'),
      // The rules a field schema cannot express are checked here, with the rest of the input: every transport rejects
      // them while validating input, before any task exists.
      input: z
        .object({
          depot: pointSchema.describe('Начало и конец маршрута'),
          points: z
            .array(pointSchema.extend({ id: z.string().min(1).max(64).describe('id точки у клиента, например «p1»') }))
            .min(1)
            .max(30)
            .describe('Точки объезда, от 1 до 30; id уникальны'),
          mode: travelModeSchema(tool.module, router.modes),
          ...(withTruck ? { truck: truckSchema.optional() } : {}),
        })
        .superRefine(checkInput),
      output,
      task: true,
    },
    async (args) => {
      const { depot, points, mode } = args;
      // truck is in the schema only for a router with the truck mode, so TypeScript does not see it in args.
      const { truck } = args as typeof args & { truck?: z.output<typeof truckSchema> };

      const nodes: Point[] = [depot, ...points];
      const ids = [DEPOT, ...points.map(({ id }) => id)];
      const matrix = await withPointIds(nodes, ids, () =>
        router.matrix({ origins: nodes, destinations: nodes, mode, ...(truck ? { truck: { weightT: truck.weight_t } } : {}) }),
      );
      requireAllPaths(matrix, ids, tool.module.id);

      const tour = await solveTour(matrix.map((row) => row.map((cell) => cell?.durationS ?? 0)));
      const stops = [0, ...tour, 0];
      const legs = stops.slice(1).map((to, k) => {
        const from = stops[k]!;
        const cell = matrix[from]![to]!; // requireAllPaths: every cell off the diagonal is present
        return { from: ids[from]!, to: ids[to]!, distance_m: cell.distanceM, duration_s: cell.durationS };
      });
      const total = {
        distance_m: legs.reduce((sum, leg) => sum + leg.distance_m, 0),
        duration_s: legs.reduce((sum, leg) => sum + leg.duration_s, 0),
      };
      const order = tour.map((i) => ids[i]!);
      return {
        data: { order, legs, total, optimal: true as const },
        text: `Порядок объезда: ${order.join(' → ')}. Итого ${distanceText(total.distance_m)}, ${durationText(total.duration_s)} без пробок.`,
      };
    },
  );
});

/** Input rules the field schemas cannot express. The hint is in the message: an issue has no other place for it. */
function checkInput(input: { points: { id: string }[]; mode: string; truck?: unknown }, ctx: z.RefinementCtx<typeof input>): void {
  const seen = new Set<string>();
  input.points.forEach(({ id }, i) => {
    const path = ['points', i, 'id'];
    if (id === DEPOT) {
      ctx.addIssue({ code: 'custom', path, message: `id «${DEPOT}» зарезервирован для депо. Выберите для точки другой id.` });
    } else if (seen.has(id)) {
      ctx.addIssue({ code: 'custom', path, message: `Повторяется id «${id}». Задайте каждой точке уникальный id.` });
    }
    seen.add(id);
  });
  if (input.truck !== undefined && input.mode !== 'truck') {
    ctx.addIssue({ code: 'custom', path: ['truck'], message: 'Параметры truck можно передать только с режимом truck. Укажите mode «truck» или уберите truck.' });
  }
}

/** The module names points by coordinates; the caller knows them by id. Points with equal coordinates are all named. */
async function withPointIds<T>(nodes: Point[], ids: string[], run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (!(error instanceof MapsError) || !error.points) throw error;
    const named = error.points;
    const pointIds = ids.filter((_, i) => named.some((p) => p.lat === nodes[i]!.lat && p.lon === nodes[i]!.lon));
    throw new MapsError(error.code, error.message, { module: error.module, hint: error.hint, pointIds });
  }
}

/** A missing cell makes the tour impossible to prove optimal: name every such pair instead of guessing. */
function requireAllPaths(matrix: MatrixCell[][], ids: string[], module: string): void {
  const missing: string[] = [];
  const pointIds: string[] = [];
  matrix.forEach((row, i) =>
    row.forEach((cell, j) => {
      if (i === j || cell !== null) return;
      missing.push(`${ids[i]} → ${ids[j]}`);
      for (const id of [ids[i]!, ids[j]!]) if (!pointIds.includes(id)) pointIds.push(id);
    }),
  );
  if (missing.length > 0) {
    throw new MapsError('no_route', `нет пути: ${missing.join(', ')}.`, { module, hint: 'Проверьте координаты и дороги у этих точек.', pointIds });
  }
}
