import type { SearchArea } from './geocoding.ts';

/** Yandex Geosuggest hint types: biz — organizations, geo — all geographic objects. */
export const SUGGEST_TYPES = ['biz', 'geo', 'house', 'street', 'metro', 'district', 'locality'] as const;
export type SuggestType = (typeof SUGGEST_TYPES)[number];

export type Suggestion = {
  title: string;
  subtitle: string | null;
  /** Object kind: business, house, street; organizations also have an activity type: cafe, drugstores. */
  tags: string[];
  /** Distance from the center of the search area; null — the service did not calculate it. */
  distanceM: number | null;
  /** Full address, e.g. "Russia, Moscow, Oruzheyny Lane, 5". The agent passes it to geocode to get coordinates. */
  address: string | null;
  /** Object id, e.g. "ymapsbm1://org?oid=56941838087": a geocoder with lookup turns it into coordinates. */
  uri: string | null;
};

export type SuggestQuery = { text: string; area?: SearchArea; types?: SuggestType[]; limit: number };

/** Port: suggestions for incomplete or inexact input. Does not return coordinates. */
export type Suggester = {
  suggest(query: SuggestQuery): Promise<Suggestion[]>;
};
