import type { Point } from './geo.ts';

export const MARKER_COLORS = ['red', 'blue', 'green', 'orange', 'violet', 'yellow', 'gray', 'white'] as const;
export type MarkerColor = (typeof MARKER_COLORS)[number];

export type Marker = { point: Point; /** Число на метке, 1–99. */ label?: number; color?: MarkerColor };

export type StaticMapQuery = {
  markers: Marker[];
  /** Линия, например маршрут; не больше 100 точек. */
  path?: Point[];
  /** Центр и масштаб — только вместе; без них сервис подбирает область под метки и линию. */
  view?: { center: Point; zoom: number };
  width: number;
  height: number;
  theme: 'light' | 'dark';
};

/** Порт: картинка карты. Линию получает готовой — маршруты строить не умеет. */
export type StaticMap = {
  /** PNG. Хранить картинку нельзя по условиям Static API. */
  render(query: StaticMapQuery): Promise<Uint8Array>;
};
