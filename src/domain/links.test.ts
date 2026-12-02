import { describe, expect, test } from 'bun:test';
import { routeParts } from './links.ts';

describe('routeParts', () => {
  test('route up to the limit is one part', () => {
    expect(routeParts(2, 20)).toEqual([{ from: 0, to: 1 }]);
    expect(routeParts(20, 20)).toEqual([{ from: 0, to: 19 }]);
  });

  test('every part but the last is full and the next one starts at the last point of the previous', () => {
    expect(routeParts(21, 20)).toEqual([{ from: 0, to: 19 }, { from: 19, to: 20 }]);
    expect(routeParts(32, 20)).toEqual([{ from: 0, to: 19 }, { from: 19, to: 31 }]);
    expect(routeParts(39, 20)).toEqual([{ from: 0, to: 19 }, { from: 19, to: 38 }]);
    expect(routeParts(40, 20)).toEqual([{ from: 0, to: 19 }, { from: 19, to: 38 }, { from: 38, to: 39 }]);
  });

  test('a part of fewer than 2 points is a bug in the caller', () => {
    expect(() => routeParts(10, 1)).toThrow();
    expect(() => routeParts(10, 0)).toThrow();
  });
});
