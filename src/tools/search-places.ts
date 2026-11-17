import * as z from 'zod/v4';
import { MapsError } from '../domain/errors.ts';
import { PLACE_CATEGORIES } from '../domain/places.ts';
import { distanceText } from './format.ts';
import { defineTool, handle, pointSchema, READ_ONLY, sourceFields } from './tool.ts';

const outputSchema = z.object({
  results: z.array(z.object({
    name: z.string().nullable(),
    category: z.enum(PLACE_CATEGORIES).nullable().describe('null — объект не из справочника категорий'),
    address: z.string().nullable(),
    point: pointSchema,
    distance_m: z.number(),
    opening_hours: z.string().nullable(),
    phone: z.string().nullable(),
    website: z.string().nullable(),
  })),
  truncated: z.boolean(),
  ...sourceFields,
});

export const searchPlacesTool = defineTool('search_places', 'places', (server, { module, port }) => {
  const inputSchema = z.object({
    near: pointSchema.describe('Центр поиска, например { lat: 55.7539, lon: 37.6208 }.'),
    category: z.enum(PLACE_CATEGORIES).optional().describe('Категория места, например cafe, pharmacy или bus_stop.'),
    name: z.string().min(2).optional().describe('Название или часть названия длиной от 2 символов, например «Пушкин».'),
    radius_m: z.number().int().min(100).max(10_000).default(1000).describe('Радиус поиска в метрах, от 100 до 10000; по умолчанию 1000.'),
    limit: z.number().int().min(1).max(20).default(10).describe('Максимум результатов, от 1 до 20; по умолчанию 10.'),
  });

  server.registerTool('search_places', {
    title: 'Найти места рядом',
    description: 'Ищет места в заданном радиусе. Укажите category, name или оба параметра; category быстрее и точнее. При truncated уменьшите radius_m: сервис упёрся в предел выдачи, ближние места могли не попасть. Пример: near { lat: 55.75, lon: 37.62 }, category «cafe», radius_m 1000.',
    inputSchema,
    outputSchema,
    annotations: READ_ONLY,
  }, handle(module, async ({ near, category, name, radius_m, limit }) => {
    if (category === undefined && name === undefined) {
      throw new MapsError('invalid_input', 'Укажите category или name.', { hint: 'Например, category «cafe» или name «Пушкин».' });
    }
    const { places, truncated } = await port.search({ near, radiusM: radius_m, ...(category ? { category } : {}), ...(name ? { name } : {}), limit });
    const results = places.map(({ distanceM, openingHours, ...place }) => ({
      ...place,
      distance_m: distanceM,
      opening_hours: openingHours,
    }));
    const list = results.length === 0
      ? 'Ничего не найдено. Измените категорию, название или радиус поиска.'
      : results.map((place, index) => `${index + 1}. ${place.name ?? 'Без названия'} — ${distanceText(place.distance_m)}, ${place.address ?? 'адрес не указан'} (${place.point.lat}, ${place.point.lon})`).join('\n');
    const text = truncated ? `${list}\nВыдача ограничена сервисом; уменьшите radius_m: ближние места могли не попасть.` : list;
    return { data: { results, truncated }, text };
  }));
});
