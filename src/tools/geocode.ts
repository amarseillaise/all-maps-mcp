import * as z from 'zod/v4';
import { MapsError } from '../domain/errors.ts';
import { locationAnswer, locationOutput } from './location.ts';
import { defineTool, pointSchema } from './tool.ts';

/** Область по умолчанию, если задан только центр: примерно город с пригородами. */
const DEFAULT_RADIUS_M = 50_000;

export const geocodeTool = defineTool('geocode', 'geocoder', (tool, geocoder) => {
  tool.register(
    {
      title: 'Найти координаты по адресу',
      description:
        'Ищет адрес или место и возвращает координаты. route и другие инструменты принимают только координаты — сначала вызовите geocode. Для неоднозначного названия задайте near и radius_m. Пример: query «Кремль, Казань», near { lat: 55.80, lon: 49.10 }.',
      input: z.object({
        query: z.string().min(1).describe('Адрес или место, например «Москва, Тверская улица 7»'),
        near: pointSchema.optional().describe('Центр области поиска, например { lat: 55.75, lon: 37.62 }'),
        radius_m: z.number().int().min(100).max(200_000).optional().describe(`Радиус области в метрах; по умолчанию ${DEFAULT_RADIUS_M}, если задан near`),
        strict: z.boolean().optional().describe('true — искать только внутри области; по умолчанию false'),
        limit: z.number().int().min(1).max(10).default(3).describe('Сколько результатов вернуть, 1–10'),
      }),
      output: locationOutput,
    },
    async ({ query, near, radius_m, strict, limit }) => {
      if (!near && (radius_m !== undefined || strict !== undefined)) {
        throw new MapsError('invalid_input', 'radius_m и strict требуют параметр near.', { hint: 'Добавьте near с центром области поиска.' });
      }
      const area = near && { center: near, radiusM: radius_m ?? DEFAULT_RADIUS_M, strict: strict ?? false };
      return locationAnswer(await geocoder.geocode({ query, area, limit }));
    },
  );
});
