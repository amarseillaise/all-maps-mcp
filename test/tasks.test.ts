import { afterEach, describe, expect, mock, spyOn, test } from 'bun:test';
import * as z from 'zod/v4';
import { MapsError } from '../src/domain/errors.ts';
import { defineModule } from '../src/modules.ts';
import { TASK_TTL_MS } from '../src/tasks.ts';
import { defineTool } from '../src/tools/tool.ts';
import { testApp } from './helpers.ts';

const linksModule = defineModule({
  id: 'links-test',
  attribution: 'Тестовые ссылки',
  provides: ['links'],
  init: () => ({ links: { maxRoutePoints: 20, point: () => '', search: () => '', route: () => '' } }),
});

/** A task tool whose run the test finishes by hand, in the order and the way it needs. */
function slowTool() {
  const runs: { resolve(): void; reject(error: unknown): void }[] = [];
  const tool = defineTool('slow', 'links', (tool) => {
    tool.register(
      { title: 'Медленный', description: 'Считает долго', input: z.object({ n: z.number() }), output: z.object({ doubled: z.number() }), task: true },
      async ({ n }) => {
        await new Promise<void>((resolve, reject) => runs.push({ resolve, reject }));
        return { data: { doubled: n * 2 }, text: `Вдвое: ${n * 2}` };
      },
    );
  });
  return { tool, runs };
}

function setup() {
  const clock = { now: 1_000_000 };
  const { tool, runs } = slowTool();
  const app = testApp({ modules: [linksModule], tools: [tool], now: () => clock.now });
  const bound = app.taskTools[0]!;
  return { clock, runs, store: app.tasks, bound, app };
}

/** Lets the task's promise settle. */
const settle = () => Bun.sleep(0);

// The console spies must not leak into other tests.
afterEach(() => mock.restore());

describe('task store', () => {
  test('working → completed, with the tool data, source and attribution', async () => {
    const { runs, store, bound } = setup();
    const started = store.start(bound, { n: 21 });
    const taskId = (started.data as { task_id: string }).task_id;
    expect(started.data).toEqual({ task_id: taskId, status: 'working' });
    expect(started.text).toContain('task_status');
    expect(started.text).toContain(taskId);

    expect(store.status(taskId).data).toEqual({ task_id: taskId, status: 'working' });
    runs[0]!.resolve();
    await settle();
    const done = store.status(taskId);
    expect(done.data).toEqual({
      task_id: taskId,
      status: 'completed',
      result: { doubled: 42, source: 'links-test', attribution: 'Тестовые ссылки' },
    });
    expect(done.text).toBe('Вдвое: 42\n\nИсточник: Тестовые ссылки.');
  });

  test('working → failed keeps code, message, module, hint and point_ids of a MapsError', async () => {
    const { runs, store, bound } = setup();
    const error = new MapsError('no_route', 'нет пути.', { module: 'valhalla', hint: 'Проверьте точки.', pointIds: ['p51'] });
    const taskId = (store.start(bound, { n: 1 }).data as { task_id: string }).task_id;
    runs[0]!.reject(error);
    await settle();
    const failed = store.status(taskId);
    expect(failed.data).toEqual({
      task_id: taskId,
      status: 'failed',
      error: { code: 'no_route', message: 'нет пути.', module: 'valhalla', hint: 'Проверьте точки.', point_ids: ['p51'] },
    });
    expect(failed.text).toBe(error.toText());
  });

  test('a failure that is not a MapsError is internal, and only the log sees the stack', async () => {
    const log = spyOn(console, 'error').mockImplementation(() => {});
    const { runs, store, bound } = setup();
    const taskId = (store.start(bound, { n: 1 }).data as { task_id: string }).task_id;
    runs[0]!.reject(new TypeError('secret detail'));
    await settle();
    const failed = store.status(taskId);
    expect(failed.data).toEqual({ task_id: taskId, status: 'failed', error: { code: 'internal', message: 'Внутренняя ошибка сервера' } });
    expect(failed.text).not.toContain('secret detail');
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0]![0])).toContain('secret detail');
  });

  test('a thrown value that is not an Error is internal as well', async () => {
    spyOn(console, 'error').mockImplementation(() => {});
    const { runs, store, bound } = setup();
    const taskId = (store.start(bound, { n: 1 }).data as { task_id: string }).task_id;
    runs[0]!.reject('строка');
    await settle();
    expect(store.status(taskId).data).toMatchObject({ status: 'failed', error: { code: 'internal' } });
  });

  test('a finished task is gone one hour after it finished, on the injected clock', async () => {
    const { clock, runs, store, bound } = setup();
    const done = (store.start(bound, { n: 1 }).data as { task_id: string }).task_id;
    runs[0]!.resolve();
    await settle();
    const failedId = (store.start(bound, { n: 2 }).data as { task_id: string }).task_id;
    runs[1]!.reject(new MapsError('no_route', 'нет пути.'));
    await settle();

    clock.now += TASK_TTL_MS - 1;
    expect(store.status(done).data).toMatchObject({ status: 'completed' });
    expect(store.status(failedId).data).toMatchObject({ status: 'failed' });

    clock.now += 1;
    for (const id of [done, failedId]) {
      expect(() => store.status(id)).toThrow(MapsError);
      expect(() => store.status(id)).toThrow(expect.objectContaining({ code: 'not_found' }));
    }
  });

  test('the hour counts from the finish, not from the start', async () => {
    const { clock, runs, store, bound } = setup();
    const taskId = (store.start(bound, { n: 1 }).data as { task_id: string }).task_id;
    clock.now += 30 * 60 * 1000;
    runs[0]!.resolve();
    await settle();
    clock.now += 45 * 60 * 1000;
    expect(store.status(taskId).data).toMatchObject({ status: 'completed' });
  });

  test('a working task never expires', async () => {
    const { clock, runs, store, bound } = setup();
    const taskId = (store.start(bound, { n: 1 }).data as { task_id: string }).task_id;
    clock.now += 24 * TASK_TTL_MS;
    expect(store.status(taskId).data).toEqual({ task_id: taskId, status: 'working' });
    runs[0]!.resolve();
    await settle();
    expect(store.status(taskId).data).toMatchObject({ status: 'completed' });
  });

  test('a finished task nobody asks about is dropped when another task is started', async () => {
    const { clock, runs, store, bound } = setup();
    const forgotten = (store.start(bound, { n: 1 }).data as { task_id: string }).task_id;
    runs[0]!.resolve();
    await settle();
    clock.now += TASK_TTL_MS;
    store.start(bound, { n: 2 });
    // Moving the clock back shows that the first task was removed by the start, not by this lookup.
    clock.now -= TASK_TTL_MS;
    expect(() => store.status(forgotten)).toThrow(expect.objectContaining({ code: 'not_found' }));
  });

  test('an unknown id is not_found with a hint to start again', () => {
    const { store } = setup();
    expect(() => store.status('no-such-task')).toThrow(
      expect.objectContaining({ code: 'not_found', message: expect.stringContaining('no-such-task'), hint: expect.stringContaining('заново') }),
    );
  });

  test('every start gets its own id, and tasks run independently', async () => {
    const { runs, store, bound } = setup();
    const a = (store.start(bound, { n: 1 }).data as { task_id: string }).task_id;
    const b = (store.start(bound, { n: 2 }).data as { task_id: string }).task_id;
    expect(a).not.toBe(b);
    runs[1]!.resolve();
    await settle();
    expect(store.status(a).data).toMatchObject({ status: 'working' });
    expect(store.status(b).data).toMatchObject({ status: 'completed', result: { doubled: 4 } });
  });
});

describe('task tools', () => {
  test('a tool cannot be a task and an image at once', () => {
    const bad = defineTool('bad', 'links', (tool) => {
      tool.register({ title: 't', description: 'd', input: z.object({}), output: z.object({}), task: true, image: true }, async () => ({ data: {}, text: '' }));
    });
    expect(() => bad.bind({ links: { module: { id: 'x', attribution: 'x' }, port: {} as never } })).toThrow('картинкой');
  });
});
