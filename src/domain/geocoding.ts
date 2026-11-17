import type { Bounds, Point } from './geo.ts';

/** Какой объект искать при обратном геокодировании. */
export const LOCATION_KINDS = ['house', 'street', 'metro', 'district', 'locality'] as const;
export type LocationKind = (typeof LOCATION_KINDS)[number];

/** Найденный объект. Поля, которых сервис не даёт, — null. */
export type Location = {
  name: string;
  /** Подзаголовок: город, регион. */
  description: string | null;
  address: string | null;
  /** Вид объекта по версии сервиса: house, street, locality и т. п. */
  kind: string | null;
  /** Только Яндекс: exact, number, near, range, street, other. */
  precision: string | null;
  point: Point;
  bounds: Bounds | null;
  /** Только Яндекс: ссылка «Открыть в Яндекс Картах», её требуют условия API. */
  mapsUrl: string | null;
};

/** Область поиска: круг, который сервис получит описанным квадратом. */
export type SearchArea = { center: Point; radiusM: number; strict: boolean };

export type GeocodeQuery = { query: string; area?: SearchArea; limit: number };
export type ReverseQuery = { point: Point; kind?: LocationKind; limit: number };

/** Порт: геокодер. Реализуют yandex_geocoder и nominatim. */
export type Geocoder = {
  /** Какие kind умеет обратное геокодирование; из списка строится схема reverse_geocode. */
  kinds: readonly LocationKind[];
  geocode(query: GeocodeQuery): Promise<Location[]>;
  reverse(query: ReverseQuery): Promise<Location[]>;
};
