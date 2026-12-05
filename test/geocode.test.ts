import { describe, expect, test } from 'bun:test';
import type { Location } from '../src/domain/geocoding.ts';
import { defineModule } from '../src/modules.ts';
import { geocodeTool } from '../src/tools/geocode.ts';
import { reverseGeocodeTool } from '../src/tools/reverse-geocode.ts';
import { connect, testApp, textOf } from './helpers.ts';

const location: Location = {
  name: 'Красная площадь', description: 'Москва', address: 'Красная площадь, Москва', kind: 'square', precision: null,
  point: { lat: 55.7539, lon: 37.6208 },
  bounds: { sw: { lat: 55.752, lon: 37.619 }, ne: { lat: 55.755, lon: 37.622 } }, mapsUrl: null,
};

function geocoder(options: { kinds?: ('house' | 'street' | 'district' | 'locality' | 'metro')[]; results?: Location[] } = {}) {
  let geocodeQuery: unknown;
  let reverseQuery: unknown;
  const module = defineModule({
    id: 'nominatim', attribution: '© OpenStreetMap contributors', provides: ['geocoder'],
    init: () => ({ geocoder: {
      kinds: options.kinds ?? ['house', 'street', 'district', 'locality'],
      geocode: async (query) => { geocodeQuery = query; return options.results ?? [location]; },
      reverse: async (query) => { reverseQuery = query; return options.results ?? [location]; },
    } }),
  });
  return { module, getGeocodeQuery: () => geocodeQuery, getReverseQuery: () => reverseQuery };
}

describe('geocode и reverse_geocode', () => {
  test('геокодирует с area и defaults, snake_case и русским списком, source/attribution', async () => {
    const stub = geocoder();
    const client = await connect(testApp({ modules: [stub.module], tools: [geocodeTool, reverseGeocodeTool] }));
    const result = await client.callTool({ name: 'geocode', arguments: { query: 'Красная площадь', near: { lat: 55.75, lon: 37.62 } } });
    expect(stub.getGeocodeQuery()).toEqual({ query: 'Красная площадь', area: { center: { lat: 55.75, lon: 37.62 }, radiusM: 50_000, strict: false }, limit: 3 });
    expect(result.structuredContent).toEqual({
      results: [{
        name: location.name, description: location.description, address: location.address, kind: location.kind,
        precision: null, point: location.point, bounds: location.bounds, maps_url: null,
      }], source: 'nominatim', attribution: '© OpenStreetMap contributors',
    });
    expect(textOf(result)).toBe('1. Красная площадь — Красная площадь, Москва (55.7539, 37.6208)\n\nИсточник: © OpenStreetMap contributors.');
  });

  test('без near area не передаётся; radius_m и strict требуют near', async () => {
    const stub = geocoder();
    const client = await connect(testApp({ modules: [stub.module], tools: [geocodeTool] }));
    await client.callTool({ name: 'geocode', arguments: { query: 'Москва' } });
    expect(stub.getGeocodeQuery()).toEqual({ query: 'Москва', limit: 3 });
    for (const args of [{ query: 'Москва', radius_m: 1000 }, { query: 'Москва', strict: true }]) {
      const result = await client.callTool({ name: 'geocode', arguments: args });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('[invalid_input] radius_m и strict требуют параметр near. Добавьте near');
    }
  });

  test('пустой ответ и reverse defaults; kind ограничен портом', async () => {
    const stub = geocoder({ kinds: ['house', 'street'], results: [] });
    const client = await connect(testApp({ modules: [stub.module], tools: [geocodeTool, reverseGeocodeTool] }));
    const reverse = await client.callTool({ name: 'reverse_geocode', arguments: { point: { lat: 55.75, lon: 37.62 } } });
    expect(stub.getReverseQuery()).toEqual({ point: { lat: 55.75, lon: 37.62 }, limit: 1 });
    expect(reverse.structuredContent).toMatchObject({ results: [], source: 'nominatim', attribution: '© OpenStreetMap contributors' });
    expect(textOf(reverse)).toContain('Ничего не найдено. Измените запрос или область поиска.');
    const { tools } = await client.listTools();
    const reverseTool = tools.find((item) => item.name === 'reverse_geocode');
    expect((reverseTool?.inputSchema.properties?.kind as { enum?: string[] } | undefined)?.enum).toEqual(['house', 'street']);
    expect((reverseTool?.inputSchema.properties?.kind as { enum?: string[] } | undefined)?.enum).not.toContain('metro');
  });

  test('uri подсказки — только у геокодера с lookup; ровно один из query и uri, область с uri не нужна', async () => {
    let lookupUri: unknown;
    const module = defineModule({
      id: 'yandex_geocoder', attribution: '© Яндекс', provides: ['geocoder'],
      init: () => ({ geocoder: {
        kinds: ['house'],
        geocode: async () => [location],
        reverse: async () => [location],
        lookup: async (uri) => { lookupUri = uri; return [location]; },
      } }),
    });
    const client = await connect(testApp({ modules: [module], tools: [geocodeTool] }));
    const found = await client.callTool({ name: 'geocode', arguments: { uri: 'ymapsbm1://org?oid=1' } });
    expect(lookupUri).toBe('ymapsbm1://org?oid=1');
    expect(found.structuredContent).toMatchObject({ results: [{ name: 'Красная площадь' }], source: 'yandex_geocoder' });
    for (const args of [{}, { query: 'Москва', uri: 'ymapsbm1://org?oid=1' }]) {
      const result = await client.callTool({ name: 'geocode', arguments: args });
      expect(textOf(result)).toContain('[invalid_input] Нужен ровно один из параметров: query или uri.');
    }
    const withArea = await client.callTool({ name: 'geocode', arguments: { uri: 'ymapsbm1://org?oid=1', near: { lat: 55.75, lon: 37.62 } } });
    expect(textOf(withArea)).toContain('[invalid_input] uri задаёт объект целиком');

    const withLookup = (await client.listTools()).tools.find((item) => item.name === 'geocode');
    expect(withLookup?.inputSchema.properties).toHaveProperty('uri');
    const plain = await connect(testApp({ modules: [geocoder().module], tools: [geocodeTool] }));
    const withoutLookup = (await plain.listTools()).tools.find((item) => item.name === 'geocode');
    expect(withoutLookup?.inputSchema.properties).not.toHaveProperty('uri');
    expect(withoutLookup?.inputSchema.required).toContain('query');
  });
});
