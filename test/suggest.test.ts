import { describe, expect, test } from 'bun:test';
import type { Suggestion, SuggestQuery } from '../src/domain/suggest.ts';
import { defineModule } from '../src/modules.ts';
import { suggestTool } from '../src/tools/suggest.ts';
import { connect, testApp, textOf } from './helpers.ts';

const suggestions: Suggestion[] = [
  { title: 'ВкусВилл', subtitle: 'Москва', tags: ['business', 'supermarket'], distanceM: 350, address: 'улица Ленина, 10, Москва', uri: 'ymapsbm1://org?oid=1' },
];

function suggester(results: Suggestion[] = suggestions) {
  let query: SuggestQuery | undefined;
  const module = defineModule({
    id: 'suggest-test', attribution: 'Данные подсказок', provides: ['suggest'],
    init: () => ({ suggest: { suggest: async (value) => { query = value; return results; } } }),
  });
  return { module, getQuery: () => query };
}

describe('suggest', () => {
  test('передаёт область и параметры; defaults, результат, текст и источник', async () => {
    const stub = suggester();
    const client = await connect(testApp({ modules: [stub.module], tools: [suggestTool] }));
    const result = await client.callTool({ name: 'suggest', arguments: { text: 'вкусвилл на ленина', near: { lat: 55.75, lon: 37.62 } } });
    expect(stub.getQuery()).toEqual({
      text: 'вкусвилл на ленина', area: { center: { lat: 55.75, lon: 37.62 }, radiusM: 50_000, strict: false }, limit: 5,
    });
    expect(result.structuredContent).toEqual({
      results: [{ title: 'ВкусВилл', subtitle: 'Москва', tags: ['business', 'supermarket'], distance_m: 350, address: 'улица Ленина, 10, Москва', uri: 'ymapsbm1://org?oid=1' }],
      source: 'suggest-test', attribution: 'Данные подсказок',
    });
    expect(textOf(result)).toBe('1. ВкусВилл — Москва (улица Ленина, 10, Москва)\nКоординат в подсказках нет; передайте uri в geocode, если он принимает uri, иначе address.\n\nИсточник: Данные подсказок.');
  });

  test('без near область не передаётся; types и limit идут в порт; area без near — invalid_input', async () => {
    const stub = suggester();
    const client = await connect(testApp({ modules: [stub.module], tools: [suggestTool] }));
    await client.callTool({ name: 'suggest', arguments: { text: 'Ленина', types: ['biz', 'street'], limit: 2 } });
    expect(stub.getQuery()).toEqual({ text: 'Ленина', types: ['biz', 'street'], limit: 2 });
    for (const args of [{ text: 'Ленина', radius_m: 1000 }, { text: 'Ленина', strict: true }]) {
      const result = await client.callTool({ name: 'suggest', arguments: args });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('[invalid_input] radius_m и strict требуют параметр near. Добавьте near');
    }
  });

  test('пустой ответ объясняет, как уточнить поиск; повторяющиеся types отвергаются', async () => {
    const stub = suggester([]);
    const client = await connect(testApp({ modules: [stub.module], tools: [suggestTool] }));
    const empty = await client.callTool({ name: 'suggest', arguments: { text: 'x' } });
    expect((empty.structuredContent as { results: unknown[] }).results).toEqual([]);
    expect(textOf(empty)).toContain('Ничего не найдено. Уточните запрос или задайте область поиска.');
    const duplicate = await client.callTool({ name: 'suggest', arguments: { text: 'x', types: ['biz', 'biz'] } });
    expect(duplicate.isError).toBe(true);
  });
});
