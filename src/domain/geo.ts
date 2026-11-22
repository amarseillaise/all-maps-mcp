/** A point on the map. Outside the server, coordinates are always in this form. */
export type Point = { lat: number; lon: number };

/** Rectangle: south-west and north-east corners. */
export type Bounds = { sw: Point; ne: Point };

const EARTH_RADIUS_M = 6_371_000;
const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

/** Straight-line distance between two points, in meters. */
export function distanceMeters(a: Point, b: Point): number {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h)));
}

/**
 * A square drawn around a circle. Map services accept a search area
 * only as a rectangle, so a circle from near + radius_m is converted here.
 */
export function boundsAround(center: Point, radiusM: number): Bounds {
  const dLat = toDeg(radiusM / EARTH_RADIUS_M);
  const dLon = dLat / Math.cos(toRad(center.lat));
  return {
    sw: { lat: Math.max(center.lat - dLat, -90), lon: center.lon - dLon },
    ne: { lat: Math.min(center.lat + dLat, 90), lon: center.lon + dLon },
  };
}

/**
 * Evenly thins a line down to `max` points, keeping the first and the last.
 * Needed for Static API: there a line may have at most 100 vertices.
 */
export function downsample(path: readonly Point[], max: number): Point[] {
  if (max < 2) throw new RangeError(`max должен быть не меньше 2, получено ${max}`);
  if (path.length <= max) return [...path];
  const step = (path.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => path[Math.round(i * step)] as Point);
}
