import * as z from 'zod/v4';
import { boundsAround } from '../../domain/geo.ts';
import type { Suggester } from '../../domain/suggest.ts';
import { defineModule } from '../../modules.ts';
import type { Http } from '../../platform/http.ts';
import type { Quota } from '../../platform/quota.ts';
import { budgetFrom, YANDEX_ATTRIBUTION, yandexError } from './common.ts';

const BASE_URL = 'https://suggest-maps.yandex.ru/v1/suggest';

const responseSchema = z.object({
  // If nothing is found, the results field may be missing (Geosuggest docs).
  results: z
    .array(
      z.object({
        title: z.object({ text: z.string() }),
        subtitle: z.object({ text: z.string() }).optional(),
        tags: z.array(z.string()).optional(),
        distance: z.object({ value: z.number() }).optional(),
        // Components are required: the full address is built from them (formatted_address has no city).
        address: z.object({ component: z.array(z.object({ name: z.string() })) }).optional(),
        uri: z.string().optional(),
      }),
    )
    .optional(),
});

export function createYandexSuggest({ key, http, quota }: { key: string; http: Http; quota: Quota }): Suggester {
  return {
    async suggest({ text, area, types, limit }) {
      const url = new URL(BASE_URL);
      // attrs=uri: the geocoder finds the suggested object by it, an organization without a house too.
      const params: Record<string, string> = { apikey: key, text, lang: 'ru', results: String(limit), print_address: '1', attrs: 'uri' };
      if (area) {
        const { sw, ne } = boundsAround(area.center, area.radiusM);
        params.ll = `${area.center.lon},${area.center.lat}`; // Yandex: longitude, latitude
        params.spn = `${ne.lon - sw.lon},${ne.lat - sw.lat}`; // width and height of the window in degrees
        if (area.strict) params.strict_bounds = '1';
      }
      if (types?.length) params.types = types.join(',');
      for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);

      quota.take();
      const data = await http.json(url, { schema: responseSchema, onError: yandexError });
      return (data.results ?? []).map((item) => ({
        title: item.title.text,
        subtitle: item.subtitle?.text ?? null,
        tags: item.tags ?? [],
        distanceM: item.distance ? Math.round(item.distance.value) : null,
        // "Russia, Moscow, Oruzheyny Lane, 5", not "Oruzheyny Lane, 5": the geocoder
        // finds the short address in three cities at once (checked against the live service); the full one matches exactly one house.
        address: item.address ? item.address.component.map((part) => part.name).join(', ') : null,
        uri: item.uri ?? null,
      }));
    },
  };
}

export const yandexSuggestModule = defineModule({
  id: 'yandex_suggest',
  attribution: YANDEX_ATTRIBUTION,
  provides: ['suggest'],
  init: ({ setting, http, quota }) => {
    const key = setting('YANDEX_SUGGEST_API_KEY');
    if (!key) return { disabled: 'не задан YANDEX_SUGGEST_API_KEY' };
    const budget = budgetFrom(setting, 'MAPS_MCP_BUDGET_SUGGEST', 900); // free limit: 1000 per day
    return { suggest: createYandexSuggest({ key, http: http(), quota: quota(budget) }) };
  },
});
