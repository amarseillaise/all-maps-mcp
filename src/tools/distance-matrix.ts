import * as z from 'zod/v4';
import { distanceText, durationText } from './format.ts';
import { defineTool, handle, pointSchema, READ_ONLY, sourceFields } from './tool.ts';

export const distanceMatrixTool = defineTool('distance_matrix', 'router', (server, { module, port }) => {
  if (!port.modes.includes('car')) throw new Error(`Модуль ${module.id} не объявил обязательный режим car`);
  server.registerTool(
    'distance_matrix',
    {
      description: 'Расстояния и время в пути между наборами координат. Сначала получите координаты адресов через geocode. Пример: сравнить путь от двух офисов до трёх вокзалов.',
      inputSchema: z.object({
        origins: z.array(pointSchema).min(1).max(10).describe('От 1 до 10 точек отправления.'),
        destinations: z.array(pointSchema).min(1).max(10).describe('От 1 до 10 точек назначения.'),
        mode: z.enum([...port.modes]).default('car').describe('Режим, например car, walk или bike.'),
      }),
      outputSchema: z.object({
        matrix: z.array(z.array(z.object({ distance_m: z.number(), duration_s: z.number() }).nullable())),
        ...sourceFields,
      }),
      annotations: READ_ONLY,
    },
    handle(module, async ({ origins, destinations, mode }) => {
      const matrix = await port.matrix({ origins, destinations, mode });
      const text = matrix.flatMap((row, i) => row.map((cell, j) =>
        `Откуда ${i + 1} → куда ${j + 1}: ${cell ? `${distanceText(cell.distanceM)}, ${durationText(cell.durationS)}` : 'недостижимо'}`,
      )).join('\n');
      return {
        data: { matrix: matrix.map((row) => row.map((cell) => cell && ({ distance_m: cell.distanceM, duration_s: cell.durationS }))) },
        text,
      };
    }),
  );
});
