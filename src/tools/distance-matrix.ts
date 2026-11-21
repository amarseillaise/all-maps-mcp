import * as z from 'zod/v4';
import { distanceText, durationText } from './format.ts';
import { travelModeSchema } from './modes.ts';
import { defineTool, pointSchema } from './tool.ts';

const output = z.object({
  matrix: z
    .array(z.array(z.object({ distance_m: z.number(), duration_s: z.number() }).nullable()))
    .describe('matrix[i][j] — от origins[i] до destinations[j]; null — маршрута нет'),
});

export const distanceMatrixTool = defineTool('distance_matrix', 'router', (tool, router) => {
  tool.register(
    {
      title: 'Расстояния между точками',
      description:
        'Расстояния и время в пути от каждой точки отправления до каждой точки назначения, без учёта пробок. Принимает только координаты — сначала geocode. Пример: какой из трёх вокзалов ближе к двум офисам.',
      input: z.object({
        origins: z.array(pointSchema).min(1).max(10).describe('Точки отправления, 1–10'),
        destinations: z.array(pointSchema).min(1).max(10).describe('Точки назначения, 1–10'),
        mode: travelModeSchema(tool.module, router.modes),
      }),
      output,
    },
    async ({ origins, destinations, mode }) => {
      const cells = await router.matrix({ origins, destinations, mode });
      const lines = cells.flatMap((row, i) =>
        row.map((cell, j) => `Откуда ${i + 1} → куда ${j + 1}: ${cell ? `${distanceText(cell.distanceM)}, ${durationText(cell.durationS)}` : 'недостижимо'}`),
      );
      return {
        data: { matrix: cells.map((row) => row.map((cell) => cell && { distance_m: cell.distanceM, duration_s: cell.durationS })) },
        text: lines.join('\n'),
      };
    },
  );
});
