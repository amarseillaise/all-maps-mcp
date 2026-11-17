import * as z from 'zod/v4';

/** Объект в ответе Nominatim (format=jsonv2). Координаты и границы приходят строками. */
export const nominatimObjectSchema = z.object({
  lat: z.string(),
  lon: z.string(),
  category: z.string().optional(),
  type: z.string().optional(),
  addresstype: z.string().nullable().optional(),
  name: z.string().optional(),
  display_name: z.string(),
  address: z.record(z.string(), z.string()).optional(),
  boundingbox: z.array(z.string()).length(4).optional(), // [minlat, maxlat, minlon, maxlon]
  extratags: z.record(z.string(), z.string()).nullable().optional(),
});
export type NominatimObject = z.infer<typeof nominatimObjectSchema>;

export const nominatimSearchSchema = z.array(nominatimObjectSchema);

/** На точку, где ничего нет (море), reverse отвечает HTTP 200 с полем error. */
export const nominatimReverseSchema = z.union([nominatimObjectSchema, z.object({ error: z.string() })]);

/** «Никольская улица, 10» — улица и дом, если они есть. */
export function streetAddress(address: NominatimObject['address']): string | null {
  return [address?.road, address?.house_number].filter(Boolean).join(', ') || null;
}

/** Общие параметры всех запросов модуля. */
export function nominatimUrl(baseUrl: string, path: '/search' | '/reverse', params: Record<string, string | number>): URL {
  const url = new URL(`${baseUrl}${path}`);
  for (const [key, value] of Object.entries({ format: 'jsonv2', addressdetails: 1, 'accept-language': 'ru', ...params })) {
    url.searchParams.set(key, String(value));
  }
  return url;
}
