import type { Bounds, Point } from './geo.ts';

/** Which kind of object to look for in reverse geocoding. */
export const LOCATION_KINDS = ['house', 'street', 'metro', 'district', 'locality'] as const;
export type LocationKind = (typeof LOCATION_KINDS)[number];

/** A found object. Fields the service does not provide are null. */
export type Location = {
  name: string;
  /** Subtitle: city, region. */
  description: string | null;
  address: string | null;
  /** Object kind as the service names it: house, street, locality, etc. */
  kind: string | null;
  /** Yandex only: exact, number, near, range, street, other. */
  precision: string | null;
  point: Point;
  bounds: Bounds | null;
  /** Yandex only: the "Open in Yandex Maps" link, which the API terms require. */
  mapsUrl: string | null;
};

/** Search area: a circle, which the service receives as a bounding square. */
export type SearchArea = { center: Point; radiusM: number; strict: boolean };

export type GeocodeQuery = { query: string; area?: SearchArea; limit: number };
export type ReverseQuery = { point: Point; kind?: LocationKind; limit: number };

/** Port: geocoder. Implemented by yandex_geocoder and nominatim. */
export type Geocoder = {
  /** Which kinds reverse geocoding supports; the reverse_geocode schema is built from this list. */
  kinds: readonly LocationKind[];
  geocode(query: GeocodeQuery): Promise<Location[]>;
  reverse(query: ReverseQuery): Promise<Location[]>;
  /**
   * Yandex only: the object behind a suggestion uri ("ymapsbm1://org?oid=…"); other geocoders do not know such uri.
   * When present, geocode accepts uri instead of query.
   */
  lookup?(uri: string): Promise<Location[]>;
};
