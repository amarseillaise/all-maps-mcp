import { describe, expect, it } from 'bun:test';
import { createHttp, type Fetch } from '../../platform/http.ts';
import { createOsrm, osrmModule } from './osrm.ts';
import routeCar from '../../../test/fixtures/osrm/route-car-steps.json';
import routeFoot from '../../../test/fixtures/osrm/route-foot-3-points.json';
import table from '../../../test/fixtures/osrm/table-car.json';
import far from '../../../test/fixtures/osrm/error-far-from-roads.json';
import noRoute from '../../../test/fixtures/osrm/error-no-route.json';

const start = { lat: 55.7539, lon: 37.6208 };
const finish = { lat: 55.8263, lon: 37.6377 };
function fixtureHttp(fixture: { status: number; body: unknown }) {
  let url: URL | undefined;
  const fetch: Fetch = async (requestUrl) => {
    url = requestUrl;
    return new Response(JSON.stringify(fixture.body), { status: fixture.status });
  };
  return { router: createOsrm(createHttp({ module: 'osrm', userAgent: 'test', fetch }), 'https://routing.test/routed-{profile}'), url: () => url };
}

describe('osrm', () => {
  it('строит маршрут с русскими шагами и правильным порядком координат', async () => {
    const test = fixtureHttp(routeCar);
    const result = await test.router.route({ points: [start, finish], mode: 'car', steps: true });
    expect(result.distanceM).toBe(12774);
    expect(result.legs[0]?.steps?.length).toBeGreaterThan(0);
    expect(result.legs[0]?.steps?.[0]?.instruction).toBeTruthy();
    expect(result.path[0]?.lat).toBeCloseTo(55.7536, 3);
    expect(test.url()?.pathname).toContain('/routed-car/route/v1/driving/37.6208,55.7539;37.6377,55.8263');
    expect(test.url()?.searchParams.get('radiuses')).toBe('1000;1000');
    expect(test.url()?.searchParams.get('steps')).toBe('true');
  });

  it('строит маршрут из трёх точек в два участка; профиль walk — foot', async () => {
    const test = fixtureHttp(routeFoot);
    const result = await test.router.route({ points: [start, { lat: 55.7298, lon: 37.601 }, finish], mode: 'walk', steps: false });
    expect(result.legs).toHaveLength(2);
    expect(result.legs[0]?.steps).toBeUndefined();
    expect(result.distanceM).toBe(16006);
    expect(test.url()?.pathname).toContain('/routed-foot/route/v1/driving/');
    expect(test.url()?.searchParams.get('radiuses')).toBe('1000;1000;1000');
    expect(test.url()?.searchParams.get('steps')).toBe('false');
  });

  it('строит матрицу с нулевыми индексами источников и целями после них', async () => {
    const test = fixtureHttp(table);
    const result = await test.router.matrix({ origins: [start, { lat: 55.7298, lon: 37.601 }], destinations: [finish, { lat: 55.7298, lon: 37.601 }], mode: 'car' });
    expect(result[0]?.[0]).toEqual({ distanceM: 12774, durationS: 1259 });
    expect(test.url()?.searchParams.get('sources')).toBe('0;1');
    expect(test.url()?.searchParams.get('destinations')).toBe('2;3');
    expect(test.url()?.searchParams.get('annotations')).toBe('distance,duration');
    expect(test.url()?.searchParams.get('radiuses')).toBe('1000;1000;1000;1000');
  });

  it('преобразует NoSegment в ошибку с нумерацией точки от единицы', async () => {
    const test = fixtureHttp(far);
    await expect(test.router.route({ points: [start, finish], mode: 'car', steps: false })).rejects.toMatchObject({ code: 'no_route', message: 'точка 2 дальше 1 км от дорог.', module: 'osrm' });
  });

  it('NoRoute (остров без моста) — no_route', async () => {
    const test = fixtureHttp(noRoute);
    await expect(test.router.route({ points: [start, finish], mode: 'car', steps: false })).rejects.toMatchObject({
      code: 'no_route',
      message: 'маршрут между точками не найден.',
      module: 'osrm',
    });
  });

  it('в ошибке матрицы точка названа как «откуда» или «куда»', async () => {
    const test = fixtureHttp(far);
    await expect(test.router.matrix({ origins: [start], destinations: [finish], mode: 'car' })).rejects.toMatchObject({
      code: 'no_route',
      message: 'точка «куда» 1 дальше 1 км от дорог.',
    });
  });

  it('объявляет только поддерживаемые режимы', () => {
    expect(testModes()).toEqual(['car', 'walk', 'bike']);
    expect(osrmModule.provides).toEqual(['router']);
  });
});

function testModes() {
  return createOsrm(createHttp({ module: 'osrm', userAgent: 'test', fetch: async () => new Response('{}') }), 'https://routing.test/routed-{profile}').modes;
}
