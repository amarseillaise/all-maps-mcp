import * as z from 'zod/v4';
import type { LocationKind } from '../domain/geocoding.ts';
import { locationAnswer, locationOutput } from './location.ts';
import { defineTool, pointSchema } from './tool.ts';

export const reverseGeocodeTool = defineTool('reverse_geocode', 'geocoder', (tool, geocoder) => {
  const [first, ...rest] = geocoder.kinds;
  if (!first) throw new Error(`Модуль ${tool.module.id} не объявил ни одного kind для обратного геокодирования`);

  tool.register(
    {
      title: 'Найти адрес по координатам',
      description: 'Определяет адрес или объект по координатам. kind сужает поиск: дом, улица, район, город. Пример: point { lat: 55.7539, lon: 37.6208 }, kind «house».',
      input: z.object({
        point: pointSchema.describe('Координаты, например { lat: 55.7539, lon: 37.6208 }'),
        // Только то, что умеет выбранный геокодер (DESIGN.md, раздел 3, правило 5).
        kind: z.enum([first, ...rest] as [LocationKind, ...LocationKind[]]).optional().describe('Какой объект искать; по умолчанию решает геокодер'),
        limit: z.number().int().min(1).max(5).default(1).describe('Сколько результатов вернуть, 1–5'),
      }),
      output: locationOutput,
    },
    async ({ point, kind, limit }) => locationAnswer(await geocoder.reverse({ point, kind, limit })),
  );
});
