import * as z from 'zod/v4';
import type { Location } from '../domain/geocoding.ts';
import { pointSchema } from './tool.ts';

/** Response of geocode and reverse_geocode. */
export const locationOutput = z.object({
  results: z.array(
    z.object({
      name: z.string(),
      description: z.string().nullable(),
      address: z.string().nullable(),
      kind: z.string().nullable(),
      precision: z.string().nullable().describe('Только Яндекс: exact, number, near, range, street, other'),
      point: pointSchema,
      bounds: z.object({ sw: pointSchema, ne: pointSchema }).nullable(),
      maps_url: z.string().nullable().describe('Только Яндекс: ссылка «Открыть в Яндекс Картах»'),
    }),
  ),
});

export function locationAnswer(results: Location[]) {
  const data = { results: results.map(({ mapsUrl, ...location }) => ({ ...location, maps_url: mapsUrl })) };
  const text = results.length
    ? results.map((item, i) => `${i + 1}. ${item.name} — ${item.address ?? item.description ?? 'адрес не указан'} (${item.point.lat}, ${item.point.lon})`).join('\n')
    : 'Ничего не найдено. Измените запрос или область поиска.';
  return { data, text };
}
