import type { Point } from '../../domain/geo.ts';
import type { Links } from '../../domain/links.ts';
import { defineModule } from '../../modules.ts';

const BASE_URL = 'https://yandex.ru/maps/';

function coordinate(value: number): string {
  return String(Number(value.toFixed(6)));
}

/** For ll and pt: longitude comes first. */
function pointCoordinates(point: Point): string {
  return `${coordinate(point.lon)},${coordinate(point.lat)}`;
}

function makeUrl(parameters: [string, string][]): string {
  const query = new URLSearchParams(parameters).toString();
  // Keep the coordinate and point separators readable; URLSearchParams encodes the other values.
  return `${BASE_URL}?${query.replaceAll('%2C', ',').replaceAll('%7E', '~')}`;
}

export const yandexLinks: Links = {
  // Verified on 2026-12-01 in the Yandex Maps app for Android: a link with 25 or 32 points opens, but the app says
  // that no more than 20 points are allowed and shows no build-route button; 20 points work.
  // `rtt` has no truck value: the app ignores rtt=truck and the driver switches truck mode on by hand.
  maxRoutePoints: 20,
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
    if (points.length > yandexLinks.maxRoutePoints) {
      throw new Error(`В ссылке на маршрут не больше ${yandexLinks.maxRoutePoints} точек, получено ${points.length}`);
    }
    const modes = { car: 'auto', transit: 'mt', walk: 'pd', bike: 'bc' } as const;
    // In rtext, unlike ll and pt, latitude comes first (Yandex docs).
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
