import * as z from 'zod/v4';
import { MapsError } from '../domain/errors.ts';
import { PLACE_CATEGORIES } from '../domain/places.ts';
import { distanceText } from './format.ts';
import { defineTool, pointSchema } from './tool.ts';

const output = z.object({
  results: z.array(
    z.object({
      name: z.string().nullable(),
      category: z.enum(PLACE_CATEGORIES).nullable().describe('null — объект не из справочника категорий'),
      address: z.string().nullable(),
      point: pointSchema,
      distance_m: z.number(),
      opening_hours: z.string().nullable().describe('В формате OpenStreetMap, например «Mo-Fr 08:00-21:00»'),
      phone: z.string().nullable(),
      website: z.string().nullable(),
    }),
  ),
  truncated: z.boolean().describe('true — сервис упёрся в предел выдачи, ближние места могли не попасть'),
});

export const searchPlacesTool = defineTool('search_places', 'places', (tool, places) => {
  tool.register(
    {
      title: 'Найти места рядом',
      description:
        'Ищет места в радиусе от точки по категории, названию или обоим сразу; ближние первыми. category точнее свободного текста. При truncated уменьшите radius_m. Пример: near { lat: 55.75, lon: 37.62 }, category «pharmacy», radius_m 500.',
      input: z.object({
        near: pointSchema.describe('Центр поиска, например { lat: 55.7539, lon: 37.6208 }'),
        category: z.enum(PLACE_CATEGORIES).optional().describe('Категория места, например cafe, pharmacy или bus_stop'),
        name: z.string().min(2).optional().describe('Название или его часть, например «Пушкин»'),
        radius_m: z.number().int().min(100).max(10_000).default(1_000).describe('Радиус поиска в метрах, 100–10000'),
        limit: z.number().int().min(1).max(20).default(10).describe('Сколько мест вернуть, 1–20'),
      }),
      output,
    },
    async ({ near, category, name, radius_m, limit }) => {
      if (!category && !name) {
        throw new MapsError('invalid_input', 'Укажите category или name.', { hint: 'Например, category «cafe» или name «Пушкин».' });
      }
      const found = await places.search({ near, radiusM: radius_m, category, name, limit });
      const results = found.places.map(({ distanceM, openingHours, ...place }) => ({ ...place, distance_m: distanceM, opening_hours: openingHours }));

      const lines = results.map(
        (place, i) => `${i + 1}. ${place.name ?? 'Без названия'} — ${distanceText(place.distance_m)}, ${place.address ?? 'адрес не указан'} (${place.point.lat}, ${place.point.lon})`,
      );
      const text = [
        lines.length ? lines.join('\n') : 'Ничего не найдено. Измените категорию, название или радиус поиска.',
        found.truncated ? 'Выдача ограничена сервисом; уменьшите radius_m: ближние места могли не попасть.' : '',
      ]
        .filter(Boolean)
        .join('\n');
      return { data: { results, truncated: found.truncated }, text };
    },
  );
});
