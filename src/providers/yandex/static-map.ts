import type { Marker, MarkerColor, StaticMap } from '../../domain/static-map.ts';
import { defineModule } from '../../modules.ts';
import type { Http } from '../../platform/http.ts';
import type { Quota } from '../../platform/quota.ts';
import { budgetFrom, YANDEX_ATTRIBUTION, yandexError } from './common.ts';

const BASE_URL = 'https://static-maps.yandex.ru/v1';

/** Marker colors of the pm2 style in Static API. */
const COLOR: Record<MarkerColor, string> = { red: 'rd', blue: 'bl', green: 'gn', orange: 'or', violet: 'vv', yellow: 'yw', gray: 'gr', white: 'wt' };

/** "37.62,55.75,pm2rdm12" — longitude, latitude, pm2 style, color, size m, number on the marker. Checked against the picture. */
const marker = ({ point, label, color = 'red' }: Marker) => `${point.lon},${point.lat},pm2${COLOR[color]}m${label ?? ''}`;

export function createYandexStaticMap({ key, http, quota }: { key: string; http: Http; quota: Quota }): StaticMap {
  return {
    async render({ markers, path, view, width, height, theme }) {
      const url = new URL(BASE_URL);
      const params: Record<string, string> = { apikey: key, lang: 'ru_RU', size: `${width},${height}`, theme };
      if (markers.length) params.pt = markers.map(marker).join('~');
      // Line: RGBA color and width, then vertices "longitude,latitude"; checked against the picture, the docs pages disagree.
      if (path?.length) params.pl = `c:1E6FD9E0,w:5,${path.map((p) => `${p.lon},${p.lat}`).join(',')}`;
      if (view) {
        params.ll = `${view.center.lon},${view.center.lat}`;
        params.z = String(view.zoom);
      }
      for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);

      quota.take();
      return http.bytes(url, { contentType: 'image/png', onError: yandexError });
    },
  };
}

export const yandexStaticMapModule = defineModule({
  id: 'yandex_static',
  attribution: YANDEX_ATTRIBUTION,
  provides: ['staticMap'],
  init: ({ setting, http, quota }) => {
    const key = setting('YANDEX_STATIC_API_KEY');
    if (!key) return { disabled: 'не задан YANDEX_STATIC_API_KEY' };
    const budget = budgetFrom(setting, 'MAPS_MCP_BUDGET_STATIC', 90); // free limit: 100 per day
    return { staticMap: createYandexStaticMap({ key, http: http(), quota: quota(budget) }) };
  },
});
