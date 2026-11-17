import { describe, expect, test } from 'bun:test';
import { boundsAround, distanceMeters, downsample, type Point } from './geo.ts';

const redSquare: Point = { lat: 55.7539, lon: 37.6208 };
const vdnh: Point = { lat: 55.8263, lon: 37.6377 };

describe('distanceMeters', () => {
  test('Красная площадь → ВДНХ около 8,1 км по прямой', () => {
    expect(distanceMeters(redSquare, vdnh)).toBeWithin(8_050, 8_200);
  });

  test('ноль для одной и той же точки', () => {
    expect(distanceMeters(redSquare, redSquare)).toBe(0);
  });
});

describe('boundsAround', () => {
  test('середины сторон квадрата лежат на окружности', () => {
    const { sw, ne } = boundsAround(redSquare, 1_000);
    const north = { lat: ne.lat, lon: redSquare.lon };
    const east = { lat: redSquare.lat, lon: ne.lon };
    const south = { lat: sw.lat, lon: redSquare.lon };
    for (const edge of [north, east, south]) expect(distanceMeters(redSquare, edge)).toBeWithin(995, 1_006);
  });

  test('широта не выходит за полюс', () => {
    const { ne } = boundsAround({ lat: 89.99, lon: 0 }, 10_000);
    expect(ne.lat).toBe(90);
  });
});

describe('downsample', () => {
  const line = Array.from({ length: 1_000 }, (_, i) => ({ lat: i, lon: i }));

  test('оставляет ровно max точек, первую и последнюю', () => {
    const result = downsample(line, 100);
    expect(result).toHaveLength(100);
    expect(result[0]).toEqual(line[0]!);
    expect(result.at(-1)).toEqual(line.at(-1)!);
  });

  test('короткую линию возвращает копией без изменений', () => {
    const short = line.slice(0, 5);
    const result = downsample(short, 100);
    expect(result).toEqual(short);
    expect(result).not.toBe(short);
  });

  test('max меньше 2 — ошибка в коде вызова', () => {
    expect(() => downsample(line, 1)).toThrow(RangeError);
  });
});
