import * as z from 'zod/v4';
import { locationAnswer, locationOutput } from './location.ts';
import { areaInputShape, searchArea } from './area.ts';
import { defineTool } from './tool.ts';

export const geocodeTool = defineTool('geocode', 'geocoder', (tool, geocoder) => {
  tool.register(
    {
      title: 'Найти координаты по адресу',
      description:
        'Ищет адрес или место и возвращает координаты. route и другие инструменты принимают только координаты — сначала вызовите geocode. Для неоднозначного названия задайте near и radius_m. Пример: query «Кремль, Казань», near { lat: 55.80, lon: 49.10 }.',
      input: z.object({
        query: z.string().min(1).describe('Адрес или место, например «Москва, Тверская улица 7»'),
        ...areaInputShape,
        limit: z.number().int().min(1).max(10).default(3).describe('Сколько результатов вернуть, 1–10'),
      }),
      output: locationOutput,
    },
    async ({ query, near, radius_m, strict, limit }) => {
      const area = searchArea(near, radius_m, strict);
      return locationAnswer(await geocoder.geocode({ query, area, limit }));
    },
  );
});
