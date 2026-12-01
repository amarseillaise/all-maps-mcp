import { describe, expect, test } from 'bun:test';
import { solveTour } from '../src/platform/tsp.ts';

function brute(costs: number[][]): number {
  const visit = (left: number[], at: number, sum: number): number => left.length === 0 ? sum + costs[at]![0]! : Math.min(...left.map((node, i) => visit(left.filter((_, j) => i !== j), node, sum + costs[at]![node]!)));
  return visit(Array.from({ length: costs.length - 1 }, (_, i) => i + 1), 0, 0);
}

describe('solveTour', () => {
  test('matches brute force on seeded asymmetric matrices', async () => {
    let seed = 173;
    const random = () => { seed = (seed * 16807) % 2147483647; return seed % 100; };
    for (const n of [6, 7, 8]) {
      const costs = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => i === j ? 0 : random()));
      const tour = await solveTour(costs);
      expect(tour).toHaveLength(n - 1);
      expect(new Set(tour).size).toBe(n - 1);
      expect([0, ...tour, 0].slice(1).reduce((sum, node, i) => sum + costs[[0, ...tour][i]!]![node]!, 0)).toBe(brute(costs));
    }
  });
  test('handles two nodes, keeps direction costs, and is deterministic', async () => {
    expect(await solveTour([[0, 3], [8, 0]])).toEqual([1]);
    const costs = [[0, 1, 50], [10, 0, 1], [1, 50, 0]];
    const first = await solveTour(costs);
    expect(first).toEqual([1, 2]);
    expect(await solveTour(costs)).toEqual(first);
  });
});
