import type { SearchArea } from './geocoding.ts';

/** Типы подсказок Геосаджеста: biz — организации, geo — все географические объекты. */
export const SUGGEST_TYPES = ['biz', 'geo', 'house', 'street', 'metro', 'district', 'locality'] as const;
export type SuggestType = (typeof SUGGEST_TYPES)[number];

export type Suggestion = {
  title: string;
  subtitle: string | null;
  /** Вид объекта: business, house, street, а у организаций ещё род деятельности: cafe, drugstores. */
  tags: string[];
  /** От центра области поиска; null — сервис не посчитал. */
  distanceM: number | null;
  /** Полный адрес: «Россия, Москва, Оружейный переулок, 5». Его агент передаёт в geocode за координатами. */
  address: string | null;
};

export type SuggestQuery = { text: string; area?: SearchArea; types?: SuggestType[]; limit: number };

/** Порт: подсказки по неполному или неточному вводу. Координат не даёт. */
export type Suggester = {
  suggest(query: SuggestQuery): Promise<Suggestion[]>;
};
