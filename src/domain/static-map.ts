import type { Point } from './geo.ts';

export const MARKER_COLORS = ['red', 'blue', 'green', 'orange', 'violet', 'yellow', 'gray', 'white'] as const;
export type MarkerColor = (typeof MARKER_COLORS)[number];

export type Marker = { point: Point; /** Number shown on the marker, 1–99. */ label?: number; color?: MarkerColor };

export type StaticMapQuery = {
  markers: Marker[];
  /** A line, e.g. a route; at most 100 points. */
  path?: Point[];
  /** Center and zoom only together; without them the service fits the area to the markers and the line. */
  view?: { center: Point; zoom: number };
  width: number;
  height: number;
  theme: 'light' | 'dark';
};

/** Port: map picture. Receives the line ready-made; it does not build routes. */
export type StaticMap = {
  /** PNG. Storing the picture is not allowed under the Static API terms. */
  render(query: StaticMapQuery): Promise<Uint8Array>;
};
