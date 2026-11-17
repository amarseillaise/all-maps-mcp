import { describe, expect, test } from 'bun:test';
import type { Place, PlaceCategory } from '../src/domain/places.ts';
import { defineModule } from '../src/modules.ts';
import { searchPlacesTool } from '../src/tools/search-places.ts';
import { connect, testApp, textOf } from './helpers.ts';

const place: Place = {
  name: 'Кафе Пушкинъ', category: 'cafe', address: 'Тверской бульвар, 26',
  point: { lat: 55.7653, lon: 37.6034 }, distanceM: 421,
  openingHours: 'ежедневно 10:00-23:00', phone: '+7 495 000-00-00', website: 'https://example.test',
};

function places(options: { results?: Place[]; truncated?: boolean } = {}) {
  let query: unknown;
  const module = defineModule({
    id: 'nominatim', attribution: '© OpenStreetMap contributors', provides: ['places'],
    init: () => ({ places: { search: async (value) => {
      query = value;
      return { places: options.results ?? [place], truncated: options.truncated ?? false };
    } } }),
  });
  return { module, getQuery: () => query };
}

describe('search_places', () => {
  test('передаёт defaults, возвращает snake_case данные, текст и источник', async () => {
    const stub = places();
    const client = await connect(testApp({ modules: [stub.module], tools: [searchPlacesTool] }));
    const result = await client.callTool({ name: 'search_places', arguments: { near: { lat: 55.75, lon: 37.62 }, category: 'cafe' } });
    expect(stub.getQuery()).toEqual({ near: { lat: 55.75, lon: 37.62 }, radiusM: 1000, category: 'cafe', limit: 10 });
    expect(result.structuredContent).toEqual({
      results: [{
        name: place.name, category: place.category, address: place.address, point: place.point,
        distance_m: 421, opening_hours: 'ежедневно 10:00-23:00', phone: place.phone, website: place.website,
      }],
      truncated: false, source: 'nominatim', attribution: '© OpenStreetMap contributors',
    });
    expect(textOf(result)).toBe('1. Кафе Пушкинъ — 421 м, Тверской бульвар, 26 (55.7653, 37.6034)\n\nИсточник: © OpenStreetMap contributors.');
  });

  test('нужна категория или название; принимает поиск только по названию', async () => {
    const stub = places({ results: [] });
    const client = await connect(testApp({ modules: [stub.module], tools: [searchPlacesTool] }));
    const invalid = await client.callTool({ name: 'search_places', arguments: { near: { lat: 55.75, lon: 37.62 } } });
    expect(invalid.isError).toBe(true);
    expect(textOf(invalid)).toContain('[invalid_input] Укажите category или name.');
    const empty = await client.callTool({ name: 'search_places', arguments: { near: { lat: 55.75, lon: 37.62 }, name: 'Пушкин' } });
    expect(stub.getQuery()).toEqual({ near: { lat: 55.75, lon: 37.62 }, radiusM: 1000, name: 'Пушкин', limit: 10 });
    expect(textOf(empty)).toContain('Ничего не найдено. Измените категорию, название или радиус поиска.');
  });

  test('truncated подсказывает уменьшить радиус', async () => {
    const stub = places({ truncated: true });
    const client = await connect(testApp({ modules: [stub.module], tools: [searchPlacesTool] }));
    const result = await client.callTool({ name: 'search_places', arguments: { near: { lat: 55.75, lon: 37.62 }, category: 'cafe', radius_m: 5000 } });
    expect(result.structuredContent).toMatchObject({ truncated: true });
    expect(textOf(result)).toContain('уменьшите radius_m: ближние места могли не попасть');
  });

  test('схема категории содержит справочник', async () => {
    const stub = places();
    const client = await connect(testApp({ modules: [stub.module], tools: [searchPlacesTool] }));
    const { tools } = await client.listTools();
    const category = tools.find((item) => item.name === 'search_places')?.inputSchema.properties?.category as { enum?: PlaceCategory[] } | undefined;
    expect(category?.enum).toContain('pharmacy');
    expect(category?.enum).toContain('cafe');
  });
});
