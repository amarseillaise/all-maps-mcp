import { expect, test } from 'bun:test';
import { type Clock, createThrottle } from './throttle.ts';

function fakeClock(): Clock & { sleeps: number[] } {
  let now = 0;
  const sleeps: number[] = [];
  return {
    sleeps,
    now: () => now,
    sleep: async (ms) => {
      sleeps.push(ms);
      now += ms;
    },
  };
}

test('выдерживает интервал между стартами задач', async () => {
  const clock = fakeClock();
  const throttle = createThrottle(1_000, clock);
  const starts: number[] = [];
  await Promise.all([1, 2, 3].map(() => throttle(async () => starts.push(clock.now()))));
  expect(starts).toEqual([0, 1_000, 2_000]);
});

test('следующая задача ждёт завершения предыдущей', async () => {
  const throttle = createThrottle(0, fakeClock());
  const events: string[] = [];
  let release!: () => void;
  const first = throttle(() => new Promise<void>((resolve) => { events.push('first:start'); release = () => { events.push('first:end'); resolve(); }; }));
  const second = throttle(async () => { events.push('second:start'); });
  await Bun.sleep(5);
  release();
  await Promise.all([first, second]);
  expect(events).toEqual(['first:start', 'first:end', 'second:start']);
});

test('ошибка задачи не останавливает очередь', async () => {
  const throttle = createThrottle(0, fakeClock());
  const failed = throttle(async () => { throw new Error('boom'); });
  await expect(failed).rejects.toThrow('boom');
  expect(await throttle(async () => 'ok')).toBe('ok');
});
