import { createHash, timingSafeEqual } from 'node:crypto';
import { createMcpHandler } from '@modelcontextprotocol/server';
import type { App } from './app.ts';
import { MapsError } from './domain/errors.ts';
import { createMcpServer } from './mcp.ts';
import { createOpenApi } from './openapi.ts';
import type { BoundTool } from './tools/tool.ts';

type HttpErrorBody = { error: { code: string; message: string; module?: string; hint?: string } };

function errorBody(error: MapsError): HttpErrorBody {
  return { error: { code: error.code, message: error.message, ...(error.module ? { module: error.module } : {}), ...(error.hint ? { hint: error.hint } : {}) } };
}

function json(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return Response.json(body, { status, headers });
}

function authorized(request: Request, token: string): boolean {
  const header = request.headers.get('authorization');
  if (!header?.startsWith('Bearer ')) return false;
  const supplied = header.slice(7);
  const expectedHash = createHash('sha256').update(token).digest();
  const suppliedHash = createHash('sha256').update(supplied).digest();
  return timingSafeEqual(expectedHash, suppliedHash);
}

function invalidInput(message: string): Response {
  return json({ error: { code: 'invalid_input', message } }, 400);
}

function toolFailure(error: unknown): Response {
  if (error instanceof MapsError) {
    const status = error.code === 'invalid_input' ? 400 : error.code === 'quota_exhausted' ? 429 : error.code === 'no_route' || error.code === 'too_far' ? 422 : 502;
    return json(errorBody(error), status);
  }
  const failure = error instanceof Error ? error : new Error(String(error));
  console.error(failure.stack ?? failure.message);
  return json({ error: { code: 'internal', message: 'Внутренняя ошибка сервера' } }, 500);
}

async function callTool(tool: BoundTool, request: Request): Promise<Response> {
  let body: unknown = {};
  const raw = await request.text();
  if (raw.trim()) {
    try { body = JSON.parse(raw) as unknown; }
    catch { return invalidInput('Некорректный JSON.'); }
  }
  const parsed = tool.input.safeParse(body);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.') || '(корень)'}: ${issue.message}`);
    return invalidInput(issues.join('; '));
  }
  try {
    const result = await tool.call(parsed.data);
    return result.image ? new Response(result.image, { status: 200, headers: { 'content-type': 'image/png' } }) : json(result.data);
  } catch (error) {
    return toolFailure(error);
  }
}

/** Pure fetch adapter: no listening socket is created here. */
export function createHttpHandler(app: App, options: { token: string }): { fetch(request: Request): Promise<Response>; close(): Promise<void> } {
  const mcp = createMcpHandler(() => createMcpServer(app));
  const byName = new Map(app.tools.map((tool) => [tool.name, tool]));
  const unavailable = new Map(app.report.tools.filter((tool) => !tool.available).map((tool) => [tool.name, tool.reason ?? 'Инструмент недоступен.']));
  const openapi = createOpenApi(app);
  return {
    async fetch(request) {
      try {
        if (!authorized(request, options.token)) return json({ error: { code: 'unauthorized', message: 'Требуется токен Bearer.' } }, 401, { 'www-authenticate': 'Bearer' });
        const { pathname } = new URL(request.url);
        if (pathname === '/mcp') return await mcp.fetch(request);
        if (pathname === '/openapi.json') return request.method === 'GET' ? json(openapi) : json({ error: { code: 'method_not_allowed', message: 'Метод не поддерживается.' } }, 405, { allow: 'GET' });
        if (pathname === '/v1/status') return request.method === 'GET' ? json(app.status().data) : json({ error: { code: 'method_not_allowed', message: 'Метод не поддерживается.' } }, 405, { allow: 'GET' });
        if (pathname.startsWith('/v1/')) {
          const name = pathname.slice('/v1/'.length);
          const tool = byName.get(name);
          if (tool) return request.method === 'POST' ? await callTool(tool, request) : json({ error: { code: 'method_not_allowed', message: 'Метод не поддерживается.' } }, 405, { allow: 'POST' });
          const reason = unavailable.get(name);
          if (reason) return json({ error: { code: 'unavailable', message: reason } }, 503);
        }
        return json({ error: { code: 'not_found', message: 'Маршрут не найден.' } }, 404);
      } catch (error) {
        return toolFailure(error);
      }
    },
    close: () => mcp.close(),
  };
}
