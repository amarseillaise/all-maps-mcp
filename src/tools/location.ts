import * as z from 'zod/v4';
import type { Location } from '../domain/geocoding.ts';
import { sourceFields } from './tool.ts';

export const locationSchema = z.object({
  name: z.string(),
  description: z.string().nullable(),
  address: z.string().nullable(),
  kind: z.string().nullable(),
  precision: z.string().nullable(),
  point: z.object({ lat: z.number(), lon: z.number() }),
  bounds: z.object({ sw: z.object({ lat: z.number(), lon: z.number() }), ne: z.object({ lat: z.number(), lon: z.number() }) }).nullable(),
  maps_url: z.string().nullable(),
});

export const locationOutputSchema = z.object({ results: z.array(locationSchema), ...sourceFields });

export function locationData(results: Location[]) {
  return {
    results: results.map(({ mapsUrl, ...location }) => ({ ...location, maps_url: mapsUrl })),
  };
}

export function locationText(results: Location[]): string {
  if (results.length === 0) return 'Ничего не найдено. Измените запрос или область поиска.';
  return results.map((item, index) => {
    const address = item.address ?? item.description ?? 'адрес не указан';
    return `${index + 1}. ${item.name} — ${address} (${item.point.lat}, ${item.point.lon})`;
  }).join('\n');
}
