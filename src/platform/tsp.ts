import highsLoader, { type LegacyHighs } from 'highs';

let highsPromise: Promise<LegacyHighs> | undefined;
const load = () => (highsPromise ??= highsLoader());

/** Exact asymmetric traveling salesperson solver, anchored at node zero. */
export async function solveTour(costs: number[][]): Promise<number[]> {
  const n = costs.length;
  if (n < 2 || costs.some((row) => row.length !== n || row.some((value) => !Number.isInteger(value) || value < 0))) throw new Error('solveTour expects a square matrix of non-negative integer costs with at least two nodes');
  const highs = await load();
  const arcs = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => [i, j] as const).filter(([a, b]) => a !== b)).flat();
  const cuts: string[] = [];
  for (let iteration = 0; iteration < 500; iteration++) {
    const objective = arcs.map(([i, j]) => `${costs[i]![j]} x_${i}_${j}`).join(' + ');
    const constraints = [
      ...Array.from({ length: n }, (_, i) => `out_${i}: ${arcs.filter(([a]) => a === i).map(([, j]) => `x_${i}_${j}`).join(' + ')} = 1`),
      ...Array.from({ length: n }, (_, j) => `in_${j}: ${arcs.filter(([, b]) => b === j).map(([i]) => `x_${i}_${j}`).join(' + ')} = 1`),
      ...cuts,
    ];
    const variables = arcs.map(([i, j]) => `x_${i}_${j}`).join(' ');
    const solution = highs.solve(`Minimize\n obj: ${objective}\nSubject To\n ${constraints.join('\n ')}\nBinary\n ${variables}\nEnd\n`, { mip_rel_gap: 0 });
    if (solution.Status !== 'Optimal') throw new Error(`HiGHS failed to prove the tour optimal: ${solution.Status}`);
    const next = new Map<number, number>();
    for (const [i, j] of arcs) if ((solution.Columns[`x_${i}_${j}`]?.Primal ?? 0) > 0.5) next.set(i, j);
    const cycles: number[][] = [];
    const unseen = new Set(Array.from({ length: n }, (_, i) => i));
    while (unseen.size) {
      const start = unseen.values().next().value as number;
      const cycle: number[] = [];
      let node = start;
      while (unseen.has(node)) { unseen.delete(node); cycle.push(node); const nextNode = next.get(node); if (nextNode === undefined) throw new Error('HiGHS solution is missing an outgoing tour edge'); node = nextNode; }
      if (node !== start) throw new Error('HiGHS returned inconsistent tour cycles');
      cycles.push(cycle);
    }
    if (cycles.length === 1) {
      const order: number[] = [];
      let node = next.get(0);
      while (node !== 0 && node !== undefined && order.length < n - 1) { order.push(node); node = next.get(node); }
      if (node !== 0 || order.length !== n - 1) throw new Error('HiGHS returned an invalid tour');
      return order;
    }
    for (const cycle of cycles) cuts.push(`cut_${cuts.length}: ${arcs.filter(([i, j]) => cycle.includes(i) && cycle.includes(j)).map(([i, j]) => `x_${i}_${j}`).join(' + ')} <= ${cycle.length - 1}`);
  }
  throw new Error('HiGHS subtour elimination exceeded 500 iterations');
}
