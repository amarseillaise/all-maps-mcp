import type { Point } from '../../domain/geo.ts';

/**
 * Декодирует линию в формате Google Encoded Polyline с точностью 6 знаков — так Valhalla
 * отдаёт форму маршрута. https://developers.google.com/maps/documentation/utilities/polylinealgorithm
 */
export function decodePolyline6(encoded: string): Point[] {
  const points: Point[] = [];
  let index = 0;
  let lat = 0;
  let lon = 0;

  const nextDelta = () => {
    let result = 0;
    let shift = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };

  while (index < encoded.length) {
    lat += nextDelta();
    lon += nextDelta();
    points.push({ lat: lat / 1e6, lon: lon / 1e6 });
  }
  return points;
}
