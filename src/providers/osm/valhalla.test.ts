import { describe, expect, it } from 'bun:test';
import { createHttp, type Fetch } from '../../platform/http.ts';
import { createValhalla, valhallaModule } from './valhalla.ts';
import routeCar from '../../../test/fixtures/valhalla/route-car-steps.json';
import routeWalk from '../../../test/fixtures/valhalla/route-walk-3-points.json';
import matrix from '../../../test/fixtures/valhalla/matrix-car.json';
import far from '../../../test/fixtures/valhalla/error-far-from-roads.json';
import noPath from '../../../test/fixtures/valhalla/error-no-path.json';
import tooFar from '../../../test/fixtures/valhalla/error-too-far.json';
import locateCar from '../../../test/fixtures/valhalla/locate-car.json';

const start = { lat: 55.7539, lon: 37.6208 };
const finish = { lat: 55.8263, lon: 37.6377 };
function fixtureHttp(fixture: { status: number; body: unknown }) {
  let request: { url: URL; init: RequestInit } | undefined;
  const fetch: Fetch = async (url, init) => {
    request = { url, init };
    // The matrix asks /locate first; locate-car is recorded for the points of matrix-car.
    const body = url.pathname.endsWith('/locate') ? locateCar.body : fixture.body;
    return new Response(JSON.stringify(body), { status: fixture.status });
  };
  return { router: createValhalla(createHttp({ module: 'valhalla', userAgent: 'test', fetch }), 'https://valhalla.test', () => {}), request: () => request };
}

describe('valhalla', () => {
  it('маршрут: переводит расстояния, шаги и shape; отправляет radius/search_cutoff', async () => {
    const test = fixtureHttp(routeCar);
    const result = await test.router.route({ points: [start, finish], mode: 'car', steps: true });
    expect(result.distanceM).toBe(11769);
    expect(result.legs[0]?.steps?.[0]?.instruction).toBeTruthy();
    expect(result.path[0]?.lat).toBeCloseTo(start.lat, 2);
    expect(result.path[0]?.lon).toBeCloseTo(start.lon, 2);
    const body = JSON.parse(String(test.request()?.init.body));
    expect(body.locations).toHaveLength(2);
    expect(body.locations[0]).toMatchObject({ lat: start.lat, lon: start.lon, radius: 200, search_cutoff: 1000 });
    expect(body).toMatchObject({ costing: 'auto', units: 'kilometers', directions_options: { language: 'ru-RU' } });
    expect(test.request()?.url.pathname).toBe('/route');
  });

  it('собирает маршрут из трёх точек в два участка и отключает шаги', async () => {
    const test = fixtureHttp(routeWalk);
    const result = await test.router.route({ points: [start, { lat: 55.7298, lon: 37.601 }, finish], mode: 'walk', steps: false });
    expect(result.legs).toHaveLength(2);
    expect(result.legs[0]?.steps).toBeUndefined();
    expect(result.distanceM).toBe(16031);
    expect(JSON.parse(String(test.request()?.init.body))).toMatchObject({ costing: 'pedestrian', directions_type: 'none' });
  });

  it('свой сервер с путём в адресе: путь сохраняется', async () => {
    let seen: URL | undefined;
    const fetch: Fetch = async (url) => {
      seen = url;
      return new Response(JSON.stringify(routeCar.body), { status: 200 });
    };
    const router = createValhalla(createHttp({ module: 'valhalla', userAgent: 'test', fetch }), 'https://maps.example/valhalla', () => {});
    await router.route({ points: [start, finish], mode: 'car', steps: false });
    expect(seen?.href).toBe('https://maps.example/valhalla/route');
  });

  it('строит матрицу и знает режимы', async () => {
    const test = fixtureHttp(matrix);
    // The request recorded in matrix-car: Red Square and Gorky Park to VDNH and Gorky Park.
    const gorkyPark = { lat: 55.7298, lon: 37.601 };
    const result = await test.router.matrix({ origins: [start, gorkyPark], destinations: [finish, gorkyPark], mode: 'car' });
    expect(result[0]?.[0]).toEqual({ distanceM: 11772, durationS: 2202 });
    expect(result[1]?.[1]).toEqual({ distanceM: 0, durationS: 0 });
    const body = JSON.parse(String(test.request()?.init.body));
    // Matrix work snaps without radius, unlike route(): see matrixLocation.
    expect(body.sources[0]).toEqual({ lat: start.lat, lon: start.lon, search_cutoff: 1000 });
    expect(body).toMatchObject({ costing: 'auto', units: 'kilometers' });
    expect(test.router.modes).toEqual(['car', 'walk', 'bike', 'truck']);
    expect(valhallaModule.provides).toEqual(['router']);
  });

  it.each([
    { fixture: far, code: 'no_route', name: 'точка дальше 1 км' },
    { fixture: noPath, code: 'no_route', name: 'маршрут не найден' },
    { fixture: tooFar, code: 'too_far', name: 'превышен предел длины' },
  ])('разбирает ошибку: $name', async ({ fixture, code }) => {
    const test = fixtureHttp(fixture);
    await expect(test.router.route({ points: [start, finish], mode: 'car', steps: false })).rejects.toMatchObject({ code, module: 'valhalla' });
  });
});
