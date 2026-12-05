import { describe, expect, test } from 'bun:test';
import { countingQuota, fixtureFetch } from '../../../test/fixture.ts';
import { createHttp } from '../../platform/http.ts';
import { createYandexSuggest } from './suggest.ts';

function suggester(fixture: string) {
  const fetch = fixtureFetch(fixture);
  const quota = countingQuota();
  const port = createYandexSuggest({ key: 'TEST_KEY', http: createHttp({ module: 'yandex_suggest', userAgent: 'test', fetch }), quota });
  return { port, fetch, quota };
}

describe('yandex_suggest', () => {
  test('организации: заголовок, подзаголовок, теги, расстояние, полный адрес из компонентов и uri', async () => {
    const { port, fetch, quota } = suggester('yandex/suggest-organization');
    const [first] = await port.suggest({ text: 'вкусвилл тверская', limit: 5 });
    expect(first).toEqual({
      title: 'ВкусВилл',
      subtitle: 'Супермаркет · Оружейный переулок, 5',
      tags: ['business', 'supermarket'],
      distanceM: 1677,
      // Not "Oruzheyny Lane, 5": the geocoder finds such an address in three cities.
      address: 'Россия, Москва, Оружейный переулок, 5',
      uri: 'ymapsbm1://org?oid=56941838087',
    });
    expect(fetch.urls[0]?.searchParams.get('attrs')).toBe('uri');
    expect(quota.taken).toBe(1);
  });

  test('область: ll и spn «долгота,широта», strict_bounds, типы через запятую', async () => {
    const { port, fetch } = suggester('yandex/suggest-organization');
    await port.suggest({ text: 'x', limit: 5, types: ['biz', 'street'], area: { center: { lat: 55.7583, lon: 37.6116 }, radiusM: 2_000, strict: true } });
    const params = fetch.urls[0]?.searchParams;
    expect(params?.get('ll')).toBe('37.6116,55.7583');
    expect(Number(params?.get('spn')?.split(',')[0])).toBeGreaterThan(Number(params?.get('spn')?.split(',')[1])); // wider by longitude
    expect(params?.get('strict_bounds')).toBe('1');
    expect(params?.get('types')).toBe('biz,street');
    expect(params?.get('print_address')).toBe('1');
  });

  test('ничего не найдено — ответ без results, пустой список', async () => {
    expect(await suggester('yandex/suggest-nothing').port.suggest({ text: 'zzz', limit: 5 })).toEqual([]);
  });
});
