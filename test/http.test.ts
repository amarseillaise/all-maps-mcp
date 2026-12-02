import { describe, expect, test } from 'bun:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { MapsError } from '../src/domain/errors.ts';
import type { Router } from '../src/domain/routing.ts';
import { defineModule } from '../src/modules.ts';
import { createHttpHandler } from '../src/http.ts';
import { routeOptimizeTool } from '../src/tools/route-optimize.ts';
import { mapsLinkTool } from '../src/tools/maps-link.ts';
import { routeTool } from '../src/tools/route.ts';
import { staticMapTool } from '../src/tools/static-map.ts';
import { connect, testApp } from './helpers.ts';

const token = '0123456789abcdef0123456789abcdef';
const auth = { authorization: `Bearer ${token}` };
const point = { lat: 55.75, lon: 37.62 };
type OpenApiSchema = { properties?: Record<string, { enum?: string[] }> };
type OpenApiOperation = {
  requestBody?: { content?: Record<string, { schema?: OpenApiSchema }> };
  responses?: Record<string, { content?: Record<string, unknown> }>;
};
type OpenApiDocument = { openapi: string; paths: Record<string, { post?: OpenApiOperation }> };

function linksModule() {
  return defineModule({ id: 'links-test', attribution: 'Тестовые ссылки', provides: ['links'], init: () => ({ links: {
    maxRoutePoints: 20, point: () => 'https://yandex.ru/maps/?pt=1', search: () => 'https://yandex.ru/maps/?text=test', route: () => 'https://yandex.ru/maps/?rtext=1',
  } }) });
}

function routerModule(failure?: 'no_route' | 'quota_exhausted') {
  const router: Router = {
    modes: ['car', 'walk'],
    async route() {
      if (failure) throw new MapsError(failure, 'Тестовая ошибка маршрута.', { module: 'router-test', hint: 'Попробуйте другие точки.' });
      return { distanceM: 1, durationS: 1, legs: [], path: [] };
    },
    async matrix() { return []; },
  };
  return defineModule({ id: 'router-test', attribution: 'Тестовый роутер', provides: ['router'], init: () => ({ router }) });
}

function staticModule() {
  return defineModule({ id: 'static-test', attribution: 'Яндекс Карты', provides: ['staticMap'], init: () => ({ staticMap: {
    async render() { return new Uint8Array([137, 80, 78, 71]); },
  } }) });
}

async function payload(response: Response) {
  return response.json() as Promise<{ error?: { code: string; message: string; module?: string; hint?: string }; [key: string]: unknown }>;
}

describe('HTTP adapter', () => {
  test('requires a bearer token on REST, MCP, and OpenAPI', async () => {
    const handler = createHttpHandler(testApp({ modules: [linksModule()], tools: [mapsLinkTool] }), { token });
    const invalidHeaders: Record<string, string>[] = [{}, { authorization: 'Bearer wrong-token' }];
    for (const path of ['/v1/status', '/mcp', '/openapi.json']) {
      for (const headers of invalidHeaders) {
        const response = await handler.fetch(new Request(`http://maps.test${path}`, { headers: new Headers(headers) }));
        expect(response.status).toBe(401);
        expect(response.headers.get('www-authenticate')).toBe('Bearer');
        expect((await payload(response)).error?.code).toBe('unauthorized');
      }
    }
    await handler.close();
  });

  test('serves status and tool JSON including module attribution', async () => {
    const handler = createHttpHandler(testApp({ modules: [linksModule()], tools: [mapsLinkTool] }), { token });
    const status = await handler.fetch(new Request('http://maps.test/v1/status', { headers: auth }));
    expect(status.status).toBe(200);
    expect((await payload(status)).tools).toEqual([{ name: 'maps_link', available: true, module: 'links-test' }]);
    const response = await handler.fetch(new Request('http://maps.test/v1/maps_link', {
      method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ action: 'point', point }),
    }));
    expect(await payload(response)).toEqual({ url: 'https://yandex.ru/maps/?pt=1', source: 'links-test', attribution: 'Тестовые ссылки' });
    await handler.close();
  });

  test('validates input and reports malformed JSON with 400', async () => {
    const handler = createHttpHandler(testApp({ modules: [linksModule()], tools: [mapsLinkTool] }), { token });
    const invalid = await handler.fetch(new Request('http://maps.test/v1/maps_link', { method: 'POST', headers: auth, body: '{"action":"point","point":{"lat":200,"lon":3}}' }));
    expect(invalid.status).toBe(400);
    expect((await payload(invalid)).error).toMatchObject({ code: 'invalid_input', message: expect.stringContaining('point.lat') });
    const malformed = await handler.fetch(new Request('http://maps.test/v1/maps_link', { method: 'POST', headers: auth, body: '{' }));
    expect(malformed.status).toBe(400);
    expect((await payload(malformed)).error?.code).toBe('invalid_input');
    await handler.close();
  });

  test('maps MapsError codes and includes module and hint', async () => {
    for (const [failure, expectedStatus] of [['no_route', 422], ['quota_exhausted', 429]] as const) {
      const handler = createHttpHandler(testApp({ modules: [routerModule(failure)], tools: [routeTool] }), { token });
      const response = await handler.fetch(new Request('http://maps.test/v1/route', {
        method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ points: [point, { lat: 56, lon: 37 }] }),
      }));
      expect(response.status).toBe(expectedStatus);
      expect((await payload(response)).error).toMatchObject({ code: failure, module: 'router-test', hint: 'Попробуйте другие точки.' });
      await handler.close();
    }
  });

  test('returns unavailable, not found, and method errors', async () => {
    const handler = createHttpHandler(testApp({ modules: [linksModule()], tools: [mapsLinkTool, routeTool] }), { token });
    const unavailable = await handler.fetch(new Request('http://maps.test/v1/route', { method: 'POST', headers: auth }));
    expect(unavailable.status).toBe(503);
    expect((await payload(unavailable)).error).toMatchObject({ code: 'unavailable', message: 'нет модуля с возможностью router' });
    const unknown = await handler.fetch(new Request('http://maps.test/v1/missing', { headers: auth }));
    expect(unknown.status).toBe(404);
    expect((await payload(unknown)).error?.code).toBe('not_found');
    const wrongMethod = await handler.fetch(new Request('http://maps.test/v1/maps_link', { headers: auth }));
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get('allow')).toBe('POST');
    await handler.close();
  });

  test('returns static map image bytes', async () => {
    const handler = createHttpHandler(testApp({ modules: [staticModule()], tools: [staticMapTool] }), { token });
    const response = await handler.fetch(new Request('http://maps.test/v1/static_map', {
      method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ markers: [{ point }] }),
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([137, 80, 78, 71]);
    await handler.close();
  });

  test('OpenAPI contains only available tools and the bound router enum', async () => {
    const handler = createHttpHandler(testApp({ modules: [linksModule(), routerModule()], tools: [mapsLinkTool, routeTool, staticMapTool] }), { token });
    const response = await handler.fetch(new Request('http://maps.test/openapi.json', { headers: auth }));
    const doc = await response.json() as OpenApiDocument;
    expect(doc.openapi).toBe('3.1.0');
    expect(Object.keys(doc.paths).sort()).toEqual(['/v1/maps_link', '/v1/route', '/v1/status']);
    expect(doc.paths['/v1/route']?.post?.requestBody?.content?.['application/json']?.schema?.properties?.mode?.enum).toEqual(['car', 'walk']);
    expect(Object.keys(doc.paths['/v1/route']?.post?.responses?.['200']?.content ?? {})).toEqual(['application/json']);
    await handler.close();
  });

  test('OpenAPI promises a PNG only for the tool that returns one', async () => {
    const handler = createHttpHandler(testApp({ modules: [staticModule()], tools: [staticMapTool] }), { token });
    const doc = await (await handler.fetch(new Request('http://maps.test/openapi.json', { headers: auth }))).json() as OpenApiDocument;
    expect(Object.keys(doc.paths['/v1/static_map']?.post?.responses?.['200']?.content ?? {})).toEqual(['image/png']);
    await handler.close();
  });

  test('OpenAPI starts route_optimize with 202 and describes the result in task_status', async () => {
    const handler = createHttpHandler(testApp({ modules: [routerModule()], tools: [routeOptimizeTool] }), { token });
    const doc = await (await handler.fetch(new Request('http://maps.test/openapi.json', { headers: auth }))).json() as {
      paths: Record<string, { post?: OpenApiOperation & { requestBody?: { content?: Record<string, { schema?: { properties?: Record<string, unknown> } }> } } }>;
    };
    expect(Object.keys(doc.paths).sort()).toEqual(['/v1/route_optimize', '/v1/status', '/v1/task_status']);

    const start = doc.paths['/v1/route_optimize']?.post?.responses;
    expect(Object.keys(start ?? {})).toEqual(['202', 'default']);
    const started = (start?.['202']?.content?.['application/json'] as { schema: { properties: Record<string, unknown> } }).schema;
    expect(Object.keys(started.properties).sort()).toEqual(['status', 'task_id']);

    const status = doc.paths['/v1/task_status']?.post;
    expect(Object.keys(status?.requestBody?.content?.['application/json']?.schema?.properties ?? {})).toEqual(['task_id']);
    expect(Object.keys(status?.responses ?? {})).toEqual(['200', '404', 'default']);
    const answer = (status?.responses?.['200']?.content?.['application/json'] as { schema: { properties: Record<string, { properties?: Record<string, unknown> }> } }).schema;
    expect(Object.keys(answer.properties).sort()).toEqual(['error', 'result', 'status', 'task_id']);
    expect(Object.keys(answer.properties.result?.properties ?? {})).toEqual(expect.arrayContaining(['order', 'legs', 'total', 'optimal', 'source', 'attribution']));
    await handler.close();
  });

  test('without a task tool there is no task_status: not in OpenAPI, not over REST, not over MCP', async () => {
    const app = testApp({ modules: [linksModule()], tools: [mapsLinkTool] });
    expect((await (await connect(app)).listTools()).tools.map((tool) => tool.name)).toEqual(['maps_status', 'maps_link']);
    const handler = createHttpHandler(app, { token });
    const doc = await (await handler.fetch(new Request('http://maps.test/openapi.json', { headers: auth }))).json() as OpenApiDocument;
    expect(Object.keys(doc.paths)).not.toContain('/v1/task_status');
    const rest = await handler.fetch(new Request('http://maps.test/v1/task_status', { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: '{"task_id":"x"}' }));
    expect(rest.status).toBe(404);
    await handler.close();
  });

  test('task_status accepts only POST', async () => {
    const handler = createHttpHandler(testApp({ modules: [routerModule()], tools: [routeOptimizeTool] }), { token });
    const response = await handler.fetch(new Request('http://maps.test/v1/task_status', { headers: auth }));
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('POST');
    await handler.close();
  });

  test('serves an MCP client over authenticated /mcp', async () => {
    const app = testApp({ modules: [linksModule()], tools: [mapsLinkTool] });
    const handler = createHttpHandler(app, { token });
    const transport = new StreamableHTTPClientTransport(new URL('http://maps.test/mcp'), {
      fetch: (url, init) => {
        const headers = new Headers(init?.headers);
        headers.set('authorization', `Bearer ${token}`);
        return handler.fetch(new Request(String(url), { ...init, headers }));
      },
    });
    const client = new Client({ name: 'http-test', version: '0' });
    await client.connect(transport);
    const listed = await client.listTools();
    expect(listed.tools.map((tool) => tool.name)).toEqual(['maps_status', 'maps_link']);
    const called = await client.callTool({ name: 'maps_link', arguments: { action: 'point', point } });
    expect(called.structuredContent).toMatchObject({ source: 'links-test', attribution: 'Тестовые ссылки' });
    await client.close();
    await handler.close();
  });
});
