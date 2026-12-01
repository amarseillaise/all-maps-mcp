import highsLoader, { type LegacyHighs } from 'highs';

// The WebAssembly module loads once per process; a solve itself keeps no state between calls.
let highs: Promise<LegacyHighs> | undefined;
const load = () => (highs ??= highsLoader());

/** Each solve adds cuts; a real 31-node instance needs a handful of rounds, 500 means something is wrong. */
const MAX_ROUNDS = 500;

/**
 * Exact asymmetric traveling salesperson tour from node 0 back to node 0, by integer costs (seconds).
 * Returns the order of nodes 1..n-1. The matrix is never symmetrised: the two directions of a pair differ.
 *
 * Integer program: x_i_j = 1 if the tour goes from i to j; one way out of and one way into every node.
 * That alone allows several separate cycles, so after each solve every cycle S of a disconnected answer gets
 * a cut "at most |S| − 1 arcs inside S", and the program is solved again until the answer is one cycle.
 */
export async function solveTour(costs: number[][]): Promise<number[]> {
  const n = costs.length;
  const valid = n >= 2 && costs.every((row) => row.length === n && row.every((cost) => Number.isInteger(cost) && cost >= 0));
  if (!valid) throw new Error('solveTour ждёт квадратную матрицу неотрицательных целых не меньше 2 × 2');

  const solver = await load();
  const arcs: [number, number][] = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j) arcs.push([i, j]);
  const x = (i: number, j: number) => `x_${i}_${j}`;
  const sum = (selected: [number, number][]) => selected.map(([i, j]) => x(i, j)).join(' + ');

  const objective = arcs.map(([i, j]) => `${costs[i]![j]} ${x(i, j)}`).join(' + ');
  const degrees = Array.from({ length: n }, (_, k) => [
    `out_${k}: ${sum(arcs.filter(([i]) => i === k))} = 1`,
    `in_${k}: ${sum(arcs.filter(([, j]) => j === k))} = 1`,
  ]).flat();
  const cuts: string[] = [];

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const program = ['Minimize', ` obj: ${objective}`, 'Subject To', ...[...degrees, ...cuts].map((c) => ` ${c}`), 'Binary', ` ${arcs.map(([i, j]) => x(i, j)).join(' ')}`, 'End', ''].join('\n');
    // mip_rel_gap 0: stop only at a proven optimum; the default 1e-4 accepts a tour up to 0.01% worse.
    const solution = solver.solve(program, { mip_rel_gap: 0 });
    if (solution.Status !== 'Optimal') throw new Error(`HiGHS не доказал оптимум: ${solution.Status}`);

    const next = new Map<number, number>();
    for (const [i, j] of arcs) if ((solution.Columns[x(i, j)]?.Primal ?? 0) > 0.5) next.set(i, j);
    const cycles = cyclesOf(next, n);
    if (cycles.length === 1) return cycles[0]!.slice(1); // the cycle starts at node 0
    for (const cycle of cycles) {
      cuts.push(`cut_${cuts.length}: ${sum(arcs.filter(([i, j]) => cycle.includes(i) && cycle.includes(j)))} <= ${cycle.length - 1}`);
    }
  }
  throw new Error(`HiGHS: исключение подциклов не сошлось за ${MAX_ROUNDS} раундов`);
}

/** Splits the chosen arcs into cycles; the first one starts at node 0. */
function cyclesOf(next: Map<number, number>, n: number): number[][] {
  const unseen = new Set(Array.from({ length: n }, (_, k) => k));
  const cycles: number[][] = [];
  for (const start of unseen) {
    const cycle: number[] = [];
    let node = start;
    while (unseen.has(node)) {
      unseen.delete(node);
      cycle.push(node);
      const to = next.get(node);
      if (to === undefined) throw new Error(`HiGHS: у узла ${node} нет исходящей дуги`);
      node = to;
    }
    if (node !== start) throw new Error('HiGHS: дуги не складываются в циклы');
    cycles.push(cycle);
  }
  return cycles;
}
