import { describe, expect, test } from 'bun:test';
import { countingQuota, fixtureFetch } from '../../../test/fixture.ts';
import { createHttp } from '../../platform/http.ts';
import { createYandexStaticMap } from './static-map.ts';

const redSquare = { lat: 55.7539, lon: 37.6208 };
const vdnh = { lat: 55.8263, lon: 37.6377 };

function staticMap(fixture: string) {
  const fetch = fixtureFetch(fixture);
  const quota = countingQuota();
  const port = createYandexStaticMap({ key: 'TEST_KEY', http: createHttp({ module: 'yandex_static', userAgent: 'test', fetch }), quota });
  return { port, fetch, quota };
}

describe('yandex_static', () => {
  test('PNG; метки pm2 с цветом и числом, линия «долгота,широта» — формат проверен по картинке', async () => {
    const { port, fetch, quota } = staticMap('yandex/static-markers-path');
    const image = await port.render({
      markers: [{ point: redSquare, label: 1 }, { point: vdnh, label: 2, color: 'blue' }],
      path: [redSquare, vdnh],
      width: 450,
      height: 300,
      theme: 'light',
    });
    expect([...image.slice(0, 4)]).toEqual([137, 80, 78, 71]); // PNG signature
    const params = fetch.urls[0]?.searchParams;
    expect(params?.get('pt')).toBe('37.6208,55.7539,pm2rdm1~37.6377,55.8263,pm2blm2');
    expect(params?.get('pl')).toBe('c:1E6FD9E0,w:5,37.6208,55.7539,37.6377,55.8263');
    expect(params?.get('size')).toBe('450,300');
    expect(params?.has('ll')).toBe(false); // without view, Yandex picks the area
    expect(quota.taken).toBe(1);
  });

  test('центр и масштаб уходят в ll и z', async () => {
    const { port, fetch } = staticMap('yandex/static-markers-path');
    await port.render({ markers: [], view: { center: redSquare, zoom: 14 }, width: 650, height: 450, theme: 'dark' });
    expect(fetch.urls[0]?.searchParams.get('ll')).toBe('37.6208,55.7539');
    expect(fetch.urls[0]?.searchParams.get('z')).toBe('14');
    expect(fetch.urls[0]?.searchParams.get('theme')).toBe('dark');
  });

  test('400 в XML — invalid_input с текстом из <message>, без разметки', async () => {
    const { port } = staticMap('yandex/static-bad-request');
    await expect(port.render({ markers: [], view: { center: redSquare, zoom: 12 }, width: 650, height: 450, theme: 'light' })).rejects.toMatchObject({
      code: 'invalid_input',
      message: 'Яндекс отклонил запрос: Wrong image size 9999, 9999. Size must be in range: 0 < width <= 650, 0 < height <= 450.',
    });
  });

  test('неверный ключ — auth', async () => {
    const { port } = staticMap('yandex/static-invalid-key');
    await expect(port.render({ markers: [], view: { center: redSquare, zoom: 12 }, width: 100, height: 100, theme: 'light' })).rejects.toMatchObject({ code: 'auth' });
  });
});
