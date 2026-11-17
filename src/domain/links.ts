import type { Point } from './geo.ts';

export const LINK_MODES = ['car', 'transit', 'walk', 'bike'] as const;
export type LinkMode = (typeof LINK_MODES)[number];

/** Порт: ссылки на карту в браузере. Сеть и ключи не нужны. */
export type Links = {
  point(query: { point: Point; zoom: number; traffic: boolean }): string;
  search(query: { text: string; near?: Point; zoom?: number; traffic: boolean }): string;
  route(query: { points: Point[]; mode: LinkMode }): string;
};
