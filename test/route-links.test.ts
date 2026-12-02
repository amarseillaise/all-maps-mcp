import { describe, expect, test } from 'bun:test';
import { createHttpHandler } from '../src/http.ts';
import { yandexLinksModule } from '../src/providers/yandex/links.ts';
import { routeLinksTool } from '../src/tools/route-links.ts';
import { connect, testApp, textOf } from './helpers.ts';

const token = '0123456789abcdef0123456789abcdef';
const auth = { authorization: `Bearer ${token}`, 'content-type': 'application/json' };

/** Distinct points, so a part's rtext shows exactly which input points it holds. */
const points = (count: number) => Array.from({ length: count }, (_, i) => ({ lat: 55 + i / 100, lon: 37 + i / 1000 }));
const rtext = (url: string) => new URL(url).searchParams.get('rtext');
const expectedRtext = (list: { lat: number; lon: number }[]) => list.map(({ lat, lon }) => `${lat},${lon}`).join('~');

type Data = { links: { url: string; from_index: number; to_index: number }[]; max_points_per_link: number; source: string; attribution: string };

async function client() {
  return connect(testApp({ modules: [yandexLinksModule], tools: [routeLinksTool] }));
}

describe('route_links', () => {
  test('32 points → two parts, each link holds exactly its points in order (lat,lon)', async () => {
    const all = points(32);
    const result = await (await client()).callTool({ name: 'route_links', arguments: { points: all } });
    const data = result.structuredContent as Data;
    expect(data.max_points_per_link).toBe(20);
    expect(data.source).toBe('yandex_links');
    expect(data.links.map(({ from_index, to_index }) => [from_index, to_index])).toEqual([[0, 19], [19, 31]]);
    for (const link of data.links) {
      expect(rtext(link.url)).toBe(expectedRtext(all.slice(link.from_index, link.to_index + 1)));
      expect(new URL(link.url).searchParams.get('rtt')).toBe('auto');
    }
    const text = textOf(result);
    expect(text).toContain(`Часть 1, точки 1–20: ${data.links[0]?.url}`);
    expect(text).toContain(`Часть 2, точки 20–32: ${data.links[1]?.url}`);
    expect(text).toContain('вручную');
  });

  test('a short route is one part; mode walk → rtt=pd', async () => {
    const result = await (await client()).callTool({ name: 'route_links', arguments: { points: points(3), mode: 'walk' } });
    const { links } = result.structuredContent as Data;
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ from_index: 0, to_index: 2 });
    expect(new URL(links[0]?.url ?? '').searchParams.get('rtt')).toBe('pd');
  });

  test('1 or 33 points and the truck mode are input errors', async () => {
    const c = await client();
    for (const args of [{ points: points(1) }, { points: points(33) }, { points: points(2), mode: 'truck' }]) {
      const result = await c.callTool({ name: 'route_links', arguments: args });
      expect(result.isError).toBe(true);
    }
  });

  test('REST answers with the same data and OpenAPI lists the tool', async () => {
    const handler = createHttpHandler(testApp({ modules: [yandexLinksModule], tools: [routeLinksTool] }), { token });
    const response = await handler.fetch(new Request('http://maps.test/v1/route_links', { method: 'POST', headers: auth, body: JSON.stringify({ points: points(21) }) }));
    expect(response.status).toBe(200);
    const data = (await response.json()) as Data;
    expect(data.links.map(({ from_index, to_index }) => [from_index, to_index])).toEqual([[0, 19], [19, 20]]);
    expect(data.max_points_per_link).toBe(20);
    const tooMany = await handler.fetch(new Request('http://maps.test/v1/route_links', { method: 'POST', headers: auth, body: JSON.stringify({ points: points(33) }) }));
    expect(tooMany.status).toBe(400);
    const doc = (await (await handler.fetch(new Request('http://maps.test/openapi.json', { headers: auth }))).json()) as { paths: Record<string, unknown> };
    expect(Object.keys(doc.paths)).toContain('/v1/route_links');
    await handler.close();
  });
});
