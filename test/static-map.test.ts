import { describe, expect, test } from 'bun:test';
import type { StaticMapQuery } from '../src/domain/static-map.ts';
import { defineModule } from '../src/modules.ts';
import { staticMapTool } from '../src/tools/static-map.ts';
import { connect, testApp, textOf } from './helpers.ts';

const point = { lat: 55.75, lon: 37.62 };
const png = new Uint8Array([137, 80, 78, 71]);

function staticMap() {
  let query: StaticMapQuery | undefined;
  const module = defineModule({
    id: 'static-test', attribution: 'Яндекс Карты', provides: ['staticMap'],
    init: () => ({ staticMap: { render: async (value) => { query = value; return png; } } }),
  });
  return { module, getQuery: () => query };
}

describe('static_map', () => {
  test('передаёт метки, линию, view и параметры; возвращает размеры и PNG', async () => {
    const stub = staticMap();
    const client = await connect(testApp({ modules: [stub.module], tools: [staticMapTool] }));
    const result = await client.callTool({ name: 'static_map', arguments: {
      markers: [{ point, label: 2, color: 'blue' }], path: [point, { lat: 55.76, lon: 37.63 }], center: point, zoom: 12,
      width: 400, height: 300, theme: 'dark',
    } });
    expect(stub.getQuery()).toEqual({
      markers: [{ point, label: 2, color: 'blue' }], path: [point, { lat: 55.76, lon: 37.63 }], view: { center: point, zoom: 12 },
      width: 400, height: 300, theme: 'dark',
    });
    expect(result.structuredContent).toEqual({ width: 400, height: 300, markers: 1, path_points: 2, source: 'static-test', attribution: 'Яндекс Карты' });
    expect(textOf(result)).toBe('Карта 400×300: 1 метка, линия из 2 точек\n\nИсточник: Яндекс Карты.');
    expect((result.content as { type: string; data?: string; mimeType?: string }[])[1]).toEqual({ type: 'image', data: 'iVBORw==', mimeType: 'image/png' });
  });

  test('defaults: пустой массив меток, размеры и светлая тема; центр без zoom не уходит в порт', async () => {
    const stub = staticMap();
    const client = await connect(testApp({ modules: [stub.module], tools: [staticMapTool] }));
    await client.callTool({ name: 'static_map', arguments: { center: point, zoom: 10 } });
    expect(stub.getQuery()).toEqual({ markers: [], view: { center: point, zoom: 10 }, width: 650, height: 450, theme: 'light' });
  });

  test('ошибки сочетаний: нет слоя карты и передан только один из center/zoom', async () => {
    const stub = staticMap();
    const client = await connect(testApp({ modules: [stub.module], tools: [staticMapTool] }));
    const empty = await client.callTool({ name: 'static_map', arguments: {} });
    expect(empty.isError).toBe(true);
    expect(textOf(empty)).toContain('[invalid_input] Нужен хотя бы один параметр: markers, path или center.');
    for (const args of [{ center: point }, { zoom: 10 }, { markers: [], center: point }]) {
      const result = await client.callTool({ name: 'static_map', arguments: args });
      expect(result.isError).toBe(true);
      if ('center' in args && !('zoom' in args)) expect(textOf(result)).toContain('[invalid_input] center и zoom задаются только вместе.');
    }
  });
});
