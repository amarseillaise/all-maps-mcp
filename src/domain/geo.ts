/** Точка на карте. Снаружи сервера координаты всегда в этом виде. */
export type Point = { lat: number; lon: number };

/** Прямоугольник: юго-западный и северо-восточный углы. */
export type Bounds = { sw: Point; ne: Point };

const EARTH_RADIUS_M = 6_371_000;
const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

/** Расстояние по прямой между точками, в метрах. */
export function distanceMeters(a: Point, b: Point): number {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h)));
}

/**
 * Квадрат, описанный вокруг круга. Сервисы карт принимают область поиска
 * только прямоугольником, поэтому круг из near + radius_m переводится сюда.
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
 * Равномерно прореживает линию до `max` точек, сохраняя первую и последнюю.
 * Нужна для Static API: у линии там не больше 100 вершин.
 */
export function downsample(path: readonly Point[], max: number): Point[] {
  if (max < 2) throw new RangeError(`max должен быть не меньше 2, получено ${max}`);
  if (path.length <= max) return [...path];
  const step = (path.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => path[Math.round(i * step)] as Point);
}
