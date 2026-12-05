import { describe, expect, test } from 'bun:test';
import { countingQuota, fixtureFetch } from '../../../test/fixture.ts';
import { createHttp } from '../../platform/http.ts';
import { createYandexGeocoder, yandexGeocoderModule } from './geocoder.ts';

function geocoder(fixture: string) {
  const fetch = fixtureFetch(fixture);
  const quota = countingQuota();
  const port = createYandexGeocoder({ key: 'TEST_KEY', http: createHttp({ module: 'yandex_geocoder', userAgent: 'test', fetch }), quota });
  return { port, fetch, quota };
}

describe('yandex_geocoder', () => {
  test('адрес: точка дома, точность, адрес и ссылка «Открыть в Картах»; запрос списан из бюджета', async () => {
    const { port, fetch, quota } = geocoder('yandex/geocode-address');
    const [first] = await port.geocode({ query: 'Москва, Тверская улица, 7', limit: 3 });
    expect(first).toMatchObject({
      name: 'Тверская улица, 7',
      description: 'Москва, Россия',
      address: 'Россия, Москва, Тверская улица, 7',
      kind: 'house',
      precision: 'exact',
      point: { lat: 55.757972, lon: 37.611212 }, // the response has "longitude latitude"
    });
    expect(first?.mapsUrl).toContain('pt=37.611212,55.757972');
    expect(quota.taken).toBe(1);
    const url = fetch.urls[0];
    expect(url?.searchParams.get('apikey')).toBe('TEST_KEY');
    expect(url?.searchParams.get('results')).toBe('3');
  });

  test('строгая область: bbox «долгота,широта~долгота,широта» и rspn=1', async () => {
    const { port, fetch } = geocoder('yandex/geocode-strict-area');
    const found = await port.geocode({ query: 'улица Баумана 1', limit: 3, area: { center: { lat: 55.7963, lon: 49.1088 }, radiusM: 10_000, strict: true } });
    expect(found[0]?.address).toContain('Казань');
    const [sw, ne] = (fetch.urls[0]?.searchParams.get('bbox') ?? '').split('~').map((corner) => corner.split(',').map(Number));
    expect(sw?.[0]).toBeLessThan(49.1088);
    expect(ne?.[1]).toBeGreaterThan(55.7963);
    expect(fetch.urls[0]?.searchParams.get('rspn')).toBe('1');
  });

  test('ничего не найдено — пустой список', async () => {
    expect(await geocoder('yandex/geocode-nothing').port.geocode({ query: 'zzz', limit: 3 })).toEqual([]);
  });

  test('обратное геокодирование: координаты «долгота,широта», kind передаётся, метро умеет', async () => {
    const { port, fetch } = geocoder('yandex/reverse-metro');
    const stations = await port.reverse({ point: { lat: 55.7583, lon: 37.6116 }, kind: 'metro', limit: 2 });
    expect(stations.map((s) => s.name)).toEqual(['метро Охотный Ряд', 'метро Театральная']);
    expect(fetch.urls[0]?.searchParams.get('geocode')).toBe('37.6116,55.7583');
    expect(fetch.urls[0]?.searchParams.get('kind')).toBe('metro');
    expect(port.kinds).toContain('metro');
  });

  test('uri подсказки: сама организация, хотя в её адресе нет дома; запрос списан из бюджета', async () => {
    const { port, fetch, quota } = geocoder('yandex/geocode-uri');
    const [org] = (await port.lookup?.('ymapsbm1://org?oid=56941838087')) ?? [];
    expect(org).toMatchObject({ name: 'ВкусВилл', kind: 'house', precision: 'other', point: { lat: 55.771266, lon: 37.597998 } });
    expect(fetch.urls[0]?.searchParams.get('uri')).toBe('ymapsbm1://org?oid=56941838087');
    expect(fetch.urls[0]?.searchParams.get('geocode')).toBeNull();
    expect(quota.taken).toBe(1);
  });

  test('неверный или неактивный ключ — auth с подсказкой про активацию', async () => {
    const { port } = geocoder('yandex/geocode-invalid-key');
    await expect(port.geocode({ query: 'Москва', limit: 1 })).rejects.toMatchObject({ code: 'auth', module: 'yandex_geocoder' });
  });

  test('модуль без ключа выключен и объясняет почему; бюджет из настройки', () => {
    const unused = () => {
      throw new Error('не должен вызываться');
    };
    expect(yandexGeocoderModule.init({ setting: () => undefined, http: unused, quota: unused, log: () => {} })).toEqual({ disabled: 'не задан YANDEX_GEOCODER_API_KEY' });
    const budgets: number[] = [];
    const settings: Record<string, string> = { YANDEX_GEOCODER_API_KEY: 'k', MAPS_MCP_BUDGET_GEOCODER: '500' };
    yandexGeocoderModule.init({ setting: (name) => settings[name], http: () => createHttp({ module: 'm', userAgent: 't' }), quota: (b) => (budgets.push(b), countingQuota()), log: () => {} });
    expect(budgets).toEqual([500]);
  });
});
