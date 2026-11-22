import type { Point } from './geo.ts';

/** Place categories. Each module decides how its service searches for them. */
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
  /** null — the object is not from the directory; this happens when searching by name only. */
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

/** Port: search for places near a point. */
export type PlaceSearch = {
  /** Places inside the circle, nearest first. truncated — the service hit its own result limit. */
  search(query: PlaceQuery): Promise<{ places: Place[]; truncated: boolean }>;
};
