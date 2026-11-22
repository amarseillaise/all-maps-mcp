import { expect, test } from 'bun:test';
import { decodePolyline6 } from './polyline.ts';

test('декодирует пример из документации Google, пересчитанный на точность 6 знаков', () => {
  // Points (38.5, -120.2), (40.7, -120.95), (43.252, -126.453) in polyline6.
  expect(decodePolyline6('_izlhA~rlgdF_{geC~ywl@_kwzCn`{nI')).toEqual([
    { lat: 38.5, lon: -120.2 },
    { lat: 40.7, lon: -120.95 },
    { lat: 43.252, lon: -126.453 },
  ]);
});

test('пустая строка — пустая линия', () => {
  expect(decodePolyline6('')).toEqual([]);
});
