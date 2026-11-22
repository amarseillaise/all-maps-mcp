export type Throttle = <T>(task: () => Promise<T>) => Promise<T>;

export type Clock = { now(): number; sleep(ms: number): Promise<void> };

const realClock: Clock = { now: Date.now, sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) };

/**
 * Task queue: strictly one at a time, and no more often than once per minIntervalMs.
 * The public OSM servers' usage policies require this: one request per second, no parallel ones.
 */
export function createThrottle(minIntervalMs: number, clock: Clock = realClock): Throttle {
  let queue: Promise<unknown> = Promise.resolve();
  let lastStart = Number.NEGATIVE_INFINITY;

  return (task) => {
    const run = queue.then(async () => {
      const wait = lastStart + minIntervalMs - clock.now();
      if (wait > 0) await clock.sleep(wait);
      lastStart = clock.now();
      return task();
    });
    // An error in one task must not stop the queue.
    queue = run.catch(() => undefined);
    return run;
  };
}
