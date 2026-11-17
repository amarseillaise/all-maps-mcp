import type { Point } from './geo.ts';

/** Категории мест. Как каждая ищется в конкретном сервисе, решает его модуль. */
export const PLACE_CATEGORIES = [
  'pharmacy', 'hospital', 'clinic', 'dentist',
  'cafe', 'restaurant', 'fast_food', 'bar',
  'supermarket', 'convenience', 'bakery', 'mall',
  'atm', 'bank', 'post_office',
  'fuel', 'charging_station', 'parking', 'car_wash', 'car_repair',
  'hotel', 'hostel',
  'school', 'kindergarten',
  'museum', 'cinema', 'theatre', 'park', 'sports_centre',
  'hairdresser', 'toilets',
  'station', 'bus_stop',
] as const;
export type PlaceCategory = (typeof PLACE_CATEGORIES)[number];

export type Place = {
  name: string | null;
  /** null — объект не из справочника: бывает при поиске только по названию. */
  category: PlaceCategory | null;
  address: string | null;
  point: Point;
  distanceM: number;
  openingHours: string | null;
  phone: string | null;
  website: string | null;
};

export type PlaceQuery = {
  near: Point;
  radiusM: number;
  category?: PlaceCategory;
  name?: string;
  limit: number;
};

/** Порт: поиск мест рядом с точкой. */
export type PlaceSearch = {
  /** Места внутри круга, ближние первыми. truncated — сервис упёрся в свой предел выдачи. */
  search(query: PlaceQuery): Promise<{ places: Place[]; truncated: boolean }>;
};
