import * as z from 'zod/v4';
import { MapsError } from '../domain/errors.ts';
import { solveTour } from '../platform/tsp.ts';
import { distanceText, durationText } from './format.ts';
import { travelModeSchema } from './modes.ts';
import { defineTool, pointSchema } from './tool.ts';

const output = z.object({
  order: z.array(z.string()),
  legs: z.array(z.object({ from: z.string(), to: z.string(), distance_m: z.number().int(), duration_s: z.number().int() })),
  total: z.object({ distance_m: z.number().int(), duration_s: z.number().int() }),
  optimal: z.literal(true).describe('Порядок доказанно оптимален по времени в пути'),
});

export const routeOptimizeTool = defineTool('route_optimize', 'router', (tool, router) => {
  const withTruck = router.modes.includes('truck');
  tool.register({
    title: 'Оптимальный порядок объезда',
    description: 'Точный оптимальный порядок по времени в пути без пробок; депо — начало и конец маршрута, от 1 до 30 точек. Большой запрос к публичному серверу может занять до ~2 минут. Параметры грузовика доступны только с режимом «truck». Пример: depot и points с id, lat, lon для расчёта порядка посещения.',
    input: z.object({
      depot: pointSchema,
      points: z.array(pointSchema.extend({ id: z.string().min(1).max(64) })).min(1).max(30),
      mode: travelModeSchema(tool.module, router.modes),
      ...(withTruck ? { truck: z.object({ weight_t: z.number().positive().max(100) }).optional() } : {}),
    }),
    output,
  }, async (args) => {
    const { depot, points, mode } = args;
    const truck = (args as typeof args & { truck?: { weight_t: number } }).truck;
    const duplicates = [...new Set(points.map(({ id }) => id).filter((id, i, all) => all.indexOf(id) !== i))];
    if (duplicates.length) throw new MapsError('invalid_input', `повторяются id точек: ${duplicates.join(', ')}.`, { module: tool.module.id, hint: 'Задайте каждой точке уникальный id.' });
    if (points.some(({ id }) => id === 'depot')) throw new MapsError('invalid_input', 'id depot зарезервирован для начальной и конечной точки.', { module: tool.module.id, hint: 'Выберите для точки другой id.' });
    if (truck && mode !== 'truck') throw new MapsError('invalid_input', 'параметры truck можно передать только с режимом truck.', { module: tool.module.id, hint: 'Укажите mode «truck» или уберите truck.' });
    const nodes = [depot, ...points];
    const ids = ['depot', ...points.map(({ id }) => id)];
    let matrix;
    try { matrix = await router.matrix({ origins: nodes, destinations: nodes, mode, ...(truck && { truck: { weightT: truck.weight_t } }) }); }
    catch (error) {
      if (!(error instanceof MapsError) || !error.points) throw error;
      const pointIds = ids.filter((_, i) => error.points?.some((point) => point.lat === nodes[i]?.lat && point.lon === nodes[i]?.lon));
      throw new MapsError(error.code, error.message, { module: error.module, hint: error.hint, pointIds });
    }
    const missing: string[] = [];
    const pairIds: string[] = [];
    for (let i = 0; i < nodes.length; i++) for (let j = 0; j < nodes.length; j++) if (i !== j && matrix[i]?.[j] === null) {
      missing.push(`${ids[i]} → ${ids[j]}`);
      for (const id of [ids[i]!, ids[j]!]) if (!pairIds.includes(id)) pairIds.push(id);
    }
    if (missing.length) throw new MapsError('no_route', `нет пути: ${missing.join(', ')}.`, { module: tool.module.id, hint: 'Проверьте координаты и дороги для указанных точек.', pointIds: pairIds });
    const orderIndexes = await solveTour(matrix.map((row) => row.map((cell) => cell?.durationS ?? 0)));
    const sequence = [0, ...orderIndexes, 0];
    const legs = sequence.slice(1).map((to, i) => {
      const from = sequence[i]!;
      const cell = matrix[from]?.[to];
      if (!cell) throw new Error('Solver selected a route with no matrix cell');
      return { from: ids[from]!, to: ids[to]!, distance_m: cell.distanceM, duration_s: cell.durationS };
    });
    const total = legs.reduce((sum, leg) => ({ distance_m: sum.distance_m + leg.distance_m, duration_s: sum.duration_s + leg.duration_s }), { distance_m: 0, duration_s: 0 });
    const order = orderIndexes.map((i) => ids[i]!);
    return { data: { order, legs, total, optimal: true as const }, text: `Порядок объезда: ${order.join(' → ')}. Итого ${distanceText(total.distance_m)}, ${durationText(total.duration_s)} без пробок.` };
  });
});
