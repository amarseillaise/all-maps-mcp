import * as z from 'zod/v4';
import { boundsAround } from '../../domain/geo.ts';
import type { Suggester } from '../../domain/suggest.ts';
import { defineModule } from '../../modules.ts';
import type { Http } from '../../platform/http.ts';
import type { Quota } from '../../platform/quota.ts';
import { budgetFrom, YANDEX_ATTRIBUTION, yandexError } from './common.ts';

const BASE_URL = 'https://suggest-maps.yandex.ru/v1/suggest';

const responseSchema = z.object({
  // Если ничего не найдено, поля results может не быть (документация Геосаджеста).
  results: z
    .array(
      z.object({
        title: z.object({ text: z.string() }),
        subtitle: z.object({ text: z.string() }).optional(),
        tags: z.array(z.string()).optional(),
        distance: z.object({ value: z.number() }).optional(),
        // Компоненты обязательны: из них собирается полный адрес (formatted_address — без города).
        address: z.object({ component: z.array(z.object({ name: z.string() })) }).optional(),
      }),
    )
    .optional(),
});

export function createYandexSuggest({ key, http, quota }: { key: string; http: Http; quota: Quota }): Suggester {
  return {
    async suggest({ text, area, types, limit }) {
      const url = new URL(BASE_URL);
      const params: Record<string, string> = { apikey: key, text, lang: 'ru', results: String(limit), print_address: '1' };
      if (area) {
        const { sw, ne } = boundsAround(area.center, area.radiusM);
        params.ll = `${area.center.lon},${area.center.lat}`; // Яндекс: долгота, широта
        params.spn = `${ne.lon - sw.lon},${ne.lat - sw.lat}`; // ширина и высота окна в градусах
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
        // «Россия, Москва, Оружейный переулок, 5», а не «Оружейный переулок, 5»: короткий адрес геокодер
        // находит в трёх городах сразу (проверено вживую), полный — ровно один дом.
        address: item.address ? item.address.component.map((part) => part.name).join(', ') : null,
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
    const budget = budgetFrom(setting, 'MAPS_MCP_BUDGET_SUGGEST', 900); // бесплатный лимит — 1000 в сутки
    return { suggest: createYandexSuggest({ key, http: http(), quota: quota(budget) }) };
  },
});
