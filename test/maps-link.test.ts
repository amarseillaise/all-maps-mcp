import { describe, expect, test } from 'bun:test';
import { yandexLinksModule } from '../src/providers/yandex/links.ts';
import { mapsLinkTool } from '../src/tools/maps-link.ts';
import { connect, testApp, textOf } from './helpers.ts';

const a = { lat: 55.7539, lon: 37.6208 };
const b = { lat: 59.9386, lon: 30.3141 };

async function client() {
  return connect(testApp({ modules: [yandexLinksModule], tools: [mapsLinkTool] }));
}

describe('maps_link', () => {
  test('point применяет масштаб по умолчанию и возвращает source/attribution', async () => {
    const result = await (await client()).callTool({ name: 'maps_link', arguments: { action: 'point', point: a } });
    const content = result.structuredContent as { url: string; source: string; attribution: string };
    expect(content.source).toBe('yandex_links');
    expect(content.attribution).toBe('Яндекс Карты');
    expect(new URL(content.url).searchParams.get('z')).toBe('16');
    expect(textOf(result)).toContain(content.url);
    expect(textOf(result)).toContain('Источник: Яндекс Карты.');
  });

  test('search передаёт текст, центр, масштаб и пробки', async () => {
    const result = await (await client()).callTool({
      name: 'maps_link',
      arguments: { action: 'search', text: 'аптека', near: a, zoom: 11, traffic: true },
    });
    const url = new URL((result.structuredContent as { url: string }).url);
    expect(url.searchParams.get('text')).toBe('аптека');
    expect(url.searchParams.get('ll')).toBe('37.6208,55.7539');
    expect(url.searchParams.get('z')).toBe('11');
    expect(url.searchParams.get('l')).toBe('map,trf');
  });

  test('action route больше не поддерживается: это input error', async () => {
    const result = await (await client()).callTool({ name: 'maps_link', arguments: { action: 'route', points: [a, b] } });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('action');
  });

  test('ошибки отсутствующих полей и параметров чужого действия — invalid_input с подсказкой', async () => {
    const c = await client();
    const missing = await c.callTool({ name: 'maps_link', arguments: { action: 'point' } });
    expect(missing.isError).toBe(true);
    expect(textOf(missing)).toContain('[invalid_input] Не задана точка.');
    expect(textOf(missing)).toContain('нужно поле point; можно добавить: zoom, traffic');

    const foreign = await c.callTool({ name: 'maps_link', arguments: { action: 'point', point: a, text: 'лишнее' } });
    expect(foreign.isError).toBe(true);
    expect(textOf(foreign)).toContain('[invalid_input] Поле text не используется');
    expect(textOf(foreign)).toContain('нужно поле point; можно добавить: zoom, traffic');

    const badSearch = await c.callTool({ name: 'maps_link', arguments: { action: 'search', text: 'x', point: a } });
    expect(badSearch.isError).toBe(true);
    expect(textOf(badSearch)).toContain('Поле point не используется');
  });
});
