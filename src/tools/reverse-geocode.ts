import * as z from 'zod/v4';
import type { LocationKind } from '../domain/geocoding.ts';
import { pointSchema } from './tool.ts';
import { defineTool, handle, READ_ONLY } from './tool.ts';
import { locationData, locationOutputSchema, locationText } from './location.ts';

export const reverseGeocodeTool = defineTool('reverse_geocode', 'geocoder', (server, { module, port }) => {
  const kindSchema = port.kinds.length > 0
    ? z.enum(port.kinds as [LocationKind, ...LocationKind[]]).describe('Тип объекта, который искать; доступные варианты зависят от геокодера.')
    : z.never();
  const inputSchema = z.object({
    point: pointSchema.describe('Координаты, например { lat: 55.7539, lon: 37.6208 }.'),
    kind: kindSchema.optional(),
    limit: z.number().int().min(1).max(5).default(1).describe('Максимум результатов, от 1 до 5; по умолчанию 1.'),
  });

  server.registerTool('reverse_geocode', {
    title: 'Найти адрес по координатам',
    description: 'Определяет адрес или объект по координатам. При необходимости ограничьте тип через kind. Пример: point { lat: 55.7539, lon: 37.6208 }, kind «house».',
    inputSchema,
    outputSchema: locationOutputSchema,
    annotations: READ_ONLY,
  }, handle(module, async ({ point, kind, limit }) => {
    const results = await port.reverse({ point, ...(kind ? { kind } : {}), limit });
    return { data: locationData(results), text: locationText(results) };
  }));
});
