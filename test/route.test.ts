import { describe, expect, test } from 'bun:test';
import { MapsError } from '../src/domain/errors.ts';
import type { Point } from '../src/domain/geo.ts';
import type { Route, Router, TravelMode } from '../src/domain/routing.ts';
import { defineModule } from '../src/modules.ts';
import { routeTool } from '../src/tools/route.ts';
import { connect, testApp, textOf } from './helpers.ts';

const routeData: Route = {
  distanceM: 12_800,
  durationS: 1_260,
  legs: [
    { distanceM: 5_000, durationS: 600, steps: [{ instruction: 'Поверните направо', distanceM: 100, durationS: 20 }] },
    { distanceM: 7_800, durationS: 660, steps: [{ instruction: 'Продолжайте прямо', distanceM: 500, durationS: 50 }] },
  ],
  path: Array.from({ length: 205 }, (_, i) => ({ lat: i / 10, lon: -i / 10 })),
};

function routerModule(options: { modes?: readonly TravelMode[]; fail?: boolean } = {}) {
  let received: { mode: TravelMode; steps: boolean } | undefined;
  const router: Router = {
    modes: options.modes ?? ['car', 'walk', 'bike'],
    async route(query) {
      received = { mode: query.mode, steps: query.steps };
      if (options.fail) throw new MapsError('no_route', 'маршрут не найден.', { module: 'stub', hint: 'Измените точки.' });
      return routeData;
    },
    async matrix() { return []; },
  };
  return {
    module: defineModule({
      id: 'stub', attribution: 'Тестовый источник', provides: ['router'], init: () => ({ router }),
    }),
    received: () => received,
  };
}

describe('route', () => {
  test('по умолчанию использует car и не возвращает steps или path', async () => {
    const stub = routerModule();
    const client = await connect(testApp({ modules: [stub.module], tools: [routeTool] }));
    const result = await client.callTool({ name: 'route', arguments: { points: [{ lat: 55.75, lon: 37.62 }, { lat: 56, lon: 36 }] } });
    expect(stub.received()).toEqual({ mode: 'car', steps: false });
    expect(result.structuredContent).toEqual({
      distance_m: 12_800, duration_s: 1_260, traffic_aware: false,
      legs: [{ distance_m: 5_000, duration_s: 600 }, { distance_m: 7_800, duration_s: 660 }],
      source: 'stub', attribution: 'Тестовый источник',
    });
    expect(textOf(result)).toContain('12,8 км, 21 мин, без учёта пробок');
    expect(textOf(result)).toContain('Участок 2: 7,8 км, 11 мин');
    expect(textOf(result)).toContain('Источник: Тестовый источник.');
  });

  test('steps и path возвращаются только по запросу, линия прореживается до 100 точек', async () => {
    const stub = routerModule();
    const client = await connect(testApp({ modules: [stub.module], tools: [routeTool] }));
    const result = await client.callTool({
      name: 'route',
      arguments: { points: [{ lat: 0, lon: 0 }, { lat: 1, lon: 1 }], mode: 'walk', steps: true, geometry: true },
    });
    const data = result.structuredContent as { legs: { steps?: unknown[] }[]; path: Point[] };
    expect(stub.received()).toEqual({ mode: 'walk', steps: true });
    expect(data.legs[0]?.steps).toEqual([{ instruction: 'Поверните направо', distance_m: 100, duration_s: 20 }]);
    expect(data.path).toHaveLength(100);
    expect(data.path[0]?.lat).toBe(routeData.path[0]?.lat);
    expect(data.path.at(-1)?.lat).toBe(routeData.path.at(-1)?.lat);
    expect(textOf(result)).toContain('1. Поверните направо — 100 м, меньше минуты');
  });

  test('enum режима строится по порту и не содержит truck', async () => {
    const stub = routerModule();
    const client = await connect(testApp({ modules: [stub.module], tools: [routeTool] }));
    const { tools } = await client.listTools();
    const schema = tools.find((tool) => tool.name === 'route')?.inputSchema as unknown as { properties?: { mode?: { enum?: string[] } } };
    expect(schema.properties?.mode?.enum).toEqual(['car', 'walk', 'bike']);
    const rejected = await client.callTool({ name: 'route', arguments: { points: [{ lat: 0, lon: 0 }, { lat: 1, lon: 1 }], mode: 'truck' } });
    expect(rejected.isError).toBe(true);
  });

  test('ошибка Router становится читаемой ошибкой MCP', async () => {
    const stub = routerModule({ fail: true });
    const client = await connect(testApp({ modules: [stub.module], tools: [routeTool] }));
    const result = await client.callTool({ name: 'route', arguments: { points: [{ lat: 0, lon: 0 }, { lat: 1, lon: 1 }] } });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe('[no_route] stub: маршрут не найден. Измените точки.');
  });

  test('регистрация падает, если модуль не объявил car', () => {
    const stub = routerModule({ modes: ['walk', 'bike'] });
    expect(() => testApp({ modules: [stub.module], tools: [routeTool] }).createServer()).toThrow('не объявил обязательный режим car');
  });
});
