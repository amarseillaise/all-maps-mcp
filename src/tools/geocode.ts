import * as z from 'zod/v4';
import { MapsError } from '../domain/errors.ts';
import { pointSchema } from './tool.ts';
import { defineTool, handle, READ_ONLY } from './tool.ts';
import { locationData, locationOutputSchema, locationText } from './location.ts';

export const geocodeTool = defineTool('geocode', 'geocoder', (server, { module, port }) => {
  const inputSchema = z.object({
    query: z.string().min(1).describe('Адрес или место, например «Красная площадь, Москва». Для маршрута сначала получите координаты через geocode.'),
    near: pointSchema.optional().describe('Центр области поиска, например { lat: 55.75, lon: 37.62 }.'),
    radius_m: z.number().int().min(100).max(200_000).optional().describe('Радиус поиска в метрах, например 5000; по умолчанию 50000 при near.'),
    strict: z.boolean().optional().describe('Искать только внутри near и radius_m; по умолчанию false.'),
    limit: z.number().int().min(1).max(10).default(3).describe('Максимум результатов, от 1 до 10; по умолчанию 3.'),
  });

  server.registerTool('geocode', {
    title: 'Найти координаты по адресу',
    description: 'Ищет адрес или место и возвращает координаты. Для неоднозначного названия задайте near и radius_m. route принимает только координаты — сначала вызовите geocode. Пример: query «Кремль, Казань», near { lat: 55.80, lon: 49.10 }.',
    inputSchema,
    outputSchema: locationOutputSchema,
    annotations: READ_ONLY,
  }, handle(module, async ({ query, near, radius_m, strict, limit }) => {
    if ((radius_m !== undefined || strict !== undefined) && near === undefined) {
      throw new MapsError('invalid_input', 'radius_m и strict требуют параметр near.', { hint: 'Добавьте near с центром области поиска.' });
    }
    const area = near ? { center: near, radiusM: radius_m ?? 50_000, strict: strict ?? false } : undefined;
    const results = await port.geocode({ query, ...(area ? { area } : {}), limit });
    return { data: locationData(results), text: locationText(results) };
  }));
});
