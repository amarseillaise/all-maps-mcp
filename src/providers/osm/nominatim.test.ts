import { describe, expect, test } from 'bun:test';
import type { Fetch } from '../../platform/http.ts';
import { createHttp } from '../../platform/http.ts';
import { nominatimModule } from './nominatim.ts';
import type { ModuleContext } from '../../modules.ts';
import addressFixture from '../../../test/fixtures/nominatim/search-address.json';
import nothingFixture from '../../../test/fixtures/nominatim/search-nothing.json';
import houseFixture from '../../../test/fixtures/nominatim/reverse-house.json';
import localityFixture from '../../../test/fixtures/nominatim/reverse-locality.json';
import seaFixture from '../../../test/fixtures/nominatim/reverse-sea.json';
import pharmacyFixture from '../../../test/fixtures/nominatim/places-pharmacy.json';
import atmFixture from '../../../test/fixtures/nominatim/places-atm.json';
import cafeFixture from '../../../test/fixtures/nominatim/places-cafe-wide.json';

const fixtures = [addressFixture, nothingFixture, houseFixture, localityFixture, seaFixture, pharmacyFixture, atmFixture, cafeFixture];
function setup(overrides: { url?: string; response?: unknown } = {}) {
  const calls: URL[] = [];
  const fetch: Fetch = async (url) => {
    calls.push(url);
    if (overrides.response !== undefined) return Response.json(overrides.response);
    const match = fixtures.find((fixture) => new URL(fixture.request.url).pathname === url.pathname &&
      [...new URL(fixture.request.url).searchParams].every(([key, value]) => key === 'viewbox' || url.searchParams.get(key) === value));
    return Response.json(match?.body ?? [], { status: match?.status ?? 200 });
  };
  const context: ModuleContext = {
    setting: (name) => name === 'NOMINATIM_URL' ? overrides.url : undefined,
    log: () => {},
    // No minIntervalMs: the one-second pause between requests is a rule of the live service; the tests do not need it.
    http: () => createHttp({ module: 'nominatim', userAgent: 'test', fetch }),
    quota: () => {
      throw new Error('модулю не нужен счётчик');
    },
  };
  const module = nominatimModule.init(context);
  if ('disabled' in module) throw new Error(module.disabled);
  return { geocoder: module.geocoder!, places: module.places!, calls };
}

describe('nominatim module', () => {
  test('разбирает адрес и пустой поиск, задаёт параметры области в порядке Nominatim', async () => {
    const { geocoder, calls } = setup();
    const results = await geocoder.geocode({ query: 'Москва, Тверская 7', limit: 3 });
    // A house has no name: the name is built from the street and number.
    expect(results[0]).toMatchObject({ name: '1-я Тверская-Ямская улица, 7', description: 'Москва', kind: 'building', precision: null, mapsUrl: null });
    expect(results[0]?.point.lat).toBeCloseTo(55.7716705);
    expect((await geocoder.geocode({ query: 'zzzqqq несуществующий адрес 999', limit: 3 }))).toEqual([]);
    await geocoder.geocode({ query: 'x', limit: 3, area: { center: { lat: 55.75, lon: 37.62 }, radiusM: 1_000, strict: true } });
    expect(calls[2]?.searchParams.get('viewbox')?.split(',')).toHaveLength(4);
    expect(calls[2]?.searchParams.get('bounded')).toBe('1');
    expect(calls[2]?.searchParams.get('limit')).toBe('3');
    expect(calls[2]?.searchParams.get('format')).toBe('jsonv2');
  });

  test('reverse использует zoom по kind, а море становится пустым списком', async () => {
    const { geocoder, calls } = setup();
    expect((await geocoder.reverse({ point: { lat: 55.7585, lon: 37.6117 }, kind: 'house', limit: 1 }))[0]?.name).toBe('Центральный университет');
    expect((await geocoder.reverse({ point: { lat: 55.7585, lon: 37.6117 }, kind: 'locality', limit: 1 }))[0]?.name).toBe('Москва');
    expect(await geocoder.reverse({ point: { lat: 72, lon: 40 }, limit: 1 })).toEqual([]);
    expect(calls.map((url) => url.searchParams.get('zoom'))).toEqual(['18', '10', '18']);
  });

  test('places отсекает дальние аптеки, сортирует, ограничивает выдачу и чистит чужие теги', async () => {
    const { places } = setup();
    const pharmacy = await places.search({ near: { lat: 55.7539, lon: 37.6208 }, radiusM: 700, category: 'pharmacy', limit: 4 });
    expect(pharmacy.places.length).toBeGreaterThan(0);
    expect(pharmacy.places.every((place) => place.category === 'pharmacy' && place.distanceM <= 700)).toBe(true);
    expect(pharmacy.places.map((place) => place.distanceM)).toEqual([...pharmacy.places.map((place) => place.distanceM)].sort((a, b) => a - b));
    const atm = await places.search({ near: { lat: 55.7539, lon: 37.6208 }, radiusM: 5_000, category: 'atm', limit: 10 });
    expect(atm.places.every((place) => place.category === 'atm')).toBe(true);
    const cafes = await places.search({ near: { lat: 55.7539, lon: 37.6208 }, radiusM: 5_000, category: 'cafe', limit: 2 });
    expect(cafes.truncated).toBe(true);
    expect(cafes.places).toHaveLength(2);
  });

  test('поиск только по названию сохраняет объекты вне справочника с category: null', async () => {
    const { places } = setup({ response: addressFixture.body });
    const found = await places.search({ near: { lat: 55.7716, lon: 37.5926 }, radiusM: 5_000, name: 'Тверская', limit: 10 });
    expect(found.places.map((place) => place.category)).toContain(null);
    expect(found.places.map((place) => place.category)).toContain('restaurant');
  });

  test('ответ не по схеме становится provider_unavailable', async () => {
    const { geocoder } = setup({ response: [{ lat: 55 }] });
    await expect(geocoder.geocode({ query: 'test', limit: 1 })).rejects.toMatchObject({ code: 'provider_unavailable' });
  });
});
