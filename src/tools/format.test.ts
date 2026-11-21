import { expect, test } from 'bun:test';
import { distanceText, durationText, plural } from './format.ts';

test('расстояние: метры до километра, дальше километры с запятой', () => {
  expect(distanceText(137.4)).toBe('137 м');
  expect(distanceText(12_774.1)).toBe('12,8 км');
});

test('время: минуты, от часа — часы и минуты', () => {
  expect(durationText(12)).toBe('меньше минуты');
  expect(durationText(1_259)).toBe('21 мин');
  expect(durationText(3_600)).toBe('1 ч');
  expect(durationText(6_660)).toBe('1 ч 51 мин');
});

test('склонение после числа', () => {
  const forms: [string, string, string] = ['метка', 'метки', 'меток'];
  expect([1, 2, 5, 11, 21, 22, 25, 112].map((n) => plural(n, forms))).toEqual(['метка', 'метки', 'меток', 'меток', 'метка', 'метки', 'меток', 'меток']);
});
