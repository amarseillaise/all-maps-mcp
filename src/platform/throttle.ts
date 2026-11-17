export type Throttle = <T>(task: () => Promise<T>) => Promise<T>;

export type Clock = { now(): number; sleep(ms: number): Promise<void> };

const realClock: Clock = { now: Date.now, sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) };

/**
 * Очередь задач: строго по одной и не чаще, чем раз в minIntervalMs.
 * Так требуют правила публичных серверов OSM: один запрос в секунду, без параллельных.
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
    // Ошибка одной задачи не должна останавливать очередь.
    queue = run.catch(() => undefined);
    return run;
  };
}
