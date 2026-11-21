import { describe, expect, test } from 'bun:test';
import * as z from 'zod/v4';
import { MapsError } from '../domain/errors.ts';
import { createHttp, type Fetch } from './http.ts';

const url = new URL('https://service.test/search?apikey=SECRET');
const anything = { schema: z.unknown() };

function httpWith(fetch: Fetch, extra: { timeoutMs?: number; log?: (line: string) => void } = {}) {
  return createHttp({ module: 'test_module', userAgent: 'maps-mcp/test', fetch, ...extra });
}

async function caught(promise: Promise<unknown>): Promise<MapsError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof MapsError) return error;
    throw error;
  }
  throw new Error('ожидалась MapsError');
}

describe('createHttp', () => {
  test('GET: User-Agent в заголовке, разобранный JSON в ответе', async () => {
    let seen: RequestInit | undefined;
    const http = httpWith(async (_, init) => {
      seen = init;
      return Response.json({ ok: 1 });
    });
    expect(await http.json(url, anything)).toEqual({ ok: 1 });
    expect(seen?.method).toBe('GET');
    expect((seen?.headers as Record<string, string>)['User-Agent']).toBe('maps-mcp/test');
  });

  test('POST: тело уходит JSON-ом', async () => {
    let seen: RequestInit | undefined;
    const http = httpWith(async (_, init) => {
      seen = init;
      return Response.json({});
    });
    await http.json(url, { ...anything, body: { a: 1 } });
    expect(seen?.method).toBe('POST');
    expect(seen?.body).toBe('{"a":1}');
  });

  test('403 — auth, подписано модулем', async () => {
    const error = await caught(httpWith(async () => new Response('Forbidden', { status: 403 })).json(url, anything));
    expect(error.code).toBe('auth');
    expect(error.module).toBe('test_module');
  });

  test('провайдер переопределяет разбор ошибки и видит тело ответа', async () => {
    const http = httpWith(async () => Response.json({ error_code: 442 }, { status: 400 }));
    const error = await caught(
      http.json(url, {
        ...anything,
        onError: (status, body) =>
          status === 400 && (body as { error_code?: number }).error_code === 442 ? { code: 'no_route', message: 'маршрут не найден.' } : undefined,
      }),
    );
    expect(error.code).toBe('no_route');
    expect(error.module).toBe('test_module');
  });

  test('таймаут — provider_unavailable с понятным текстом', async () => {
    const hang: Fetch = (_, init) => new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(init.signal?.reason)));
    const error = await caught(httpWith(hang, { timeoutMs: 20 }).json(url, anything));
    expect(error.code).toBe('provider_unavailable');
    expect(error.message).toContain('не ответил');
  });

  test('успешный ответ не в JSON — provider_unavailable', async () => {
    const error = await caught(httpWith(async () => new Response('<html>')).json(url, anything));
    expect(error.code).toBe('provider_unavailable');
  });

  test('ответ не по схеме — provider_unavailable с указанием поля', async () => {
    const http = httpWith(async () => Response.json({ routes: [{ distance: 'много' }] }));
    const error = await caught(http.json(url, { schema: z.object({ routes: z.array(z.object({ distance: z.number() })) }) }));
    expect(error.code).toBe('provider_unavailable');
    expect(error.message).toContain('поле routes.0.distance');
  });

  test('bytes: картинка приходит байтами, Accept — ожидаемый тип', async () => {
    let seen: RequestInit | undefined;
    const http = httpWith(async (_, init) => {
      seen = init;
      return new Response(new Uint8Array([137, 80, 78, 71]), { headers: { 'Content-Type': 'image/png' } });
    });
    expect(await http.bytes(url, { contentType: 'image/png' })).toEqual(new Uint8Array([137, 80, 78, 71]));
    expect((seen?.headers as Record<string, string>).Accept).toBe('image/png');
  });

  test('bytes: текст вместо картинки — provider_unavailable, а не мусор агенту', async () => {
    const http = httpWith(async () => new Response('Invalid api key', { headers: { 'Content-Type': 'application/octet-stream' } }));
    const error = await caught(http.bytes(url, { contentType: 'image/png' }));
    expect(error.code).toBe('provider_unavailable');
    expect(error.message).toContain('вместо image/png');
  });

  test('bytes: 403 — auth', async () => {
    const error = await caught(httpWith(async () => new Response('Invalid api key', { status: 403 })).bytes(url, { contentType: 'image/png' }));
    expect(error.code).toBe('auth');
  });

  test('ключ из параметров запроса не попадает в журнал', async () => {
    const lines: string[] = [];
    await httpWith(async () => Response.json({}), { log: (line) => lines.push(line) }).json(url, anything);
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain('SECRET');
  });
});
