import type { Point } from '../../domain/geo.ts';
import type { Links } from '../../domain/links.ts';
import { defineModule } from '../../modules.ts';

const BASE_URL = 'https://yandex.ru/maps/';

function coordinate(value: number): string {
  return String(Number(value.toFixed(6)));
}

/** Для ll и pt: сначала долгота. */
function pointCoordinates(point: Point): string {
  return `${coordinate(point.lon)},${coordinate(point.lat)}`;
}

function makeUrl(parameters: [string, string][]): string {
  const query = new URLSearchParams(parameters).toString();
  // Разделители координат и точек оставляем читаемыми; остальные значения кодирует URLSearchParams.
  return `${BASE_URL}?${query.replaceAll('%2C', ',').replaceAll('%7E', '~')}`;
}

export const yandexLinks: Links = {
  point({ point, zoom, traffic }) {
    return makeUrl([
      ['ll', pointCoordinates(point)],
      ['pt', pointCoordinates(point)],
      ['z', String(zoom)],
      ['l', traffic ? 'map,trf' : 'map'],
    ]);
  },
  search({ text, near, zoom, traffic }) {
    const parameters: [string, string][] = [['text', text]];
    if (near) parameters.push(['ll', pointCoordinates(near)]);
    if (zoom !== undefined) parameters.push(['z', String(zoom)]);
    parameters.push(['l', traffic ? 'map,trf' : 'map']);
    return makeUrl(parameters);
  },
  route({ points, mode }) {
    const modes = { car: 'auto', transit: 'mt', walk: 'pd', bike: 'bc' } as const;
    // В rtext, в отличие от ll и pt, сначала широта (документация Яндекса).
    const routePoints = points.map(({ lat, lon }) => `${coordinate(lat)},${coordinate(lon)}`).join('~');
    return makeUrl([
      ['rtext', routePoints],
      ['rtt', modes[mode]],
    ]);
  },
};

export const yandexLinksModule = defineModule({
  id: 'yandex_links',
  attribution: 'Яндекс Карты',
  provides: ['links'],
  init: () => ({ links: yandexLinks }),
});
