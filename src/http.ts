import { createHash, timingSafeEqual } from 'node:crypto';
import { createMcpHandler } from '@modelcontextprotocol/server';
import type { App } from './app.ts';
import type * as z from 'zod/v4';
import { type ErrorCode, internalError, MapsError } from './domain/errors.ts';
import { createMcpServer } from './mcp.ts';
import { createOpenApi } from './openapi.ts';
import { TASK_STATUS_NAME, taskStatusInput } from './tools/task-status.ts';
import type { BoundTool } from './tools/tool.ts';

/** A table rather than a chain of conditions: a new ErrorCode does not compile until it gets a status. */
const STATUS: Record<ErrorCode, number> = {
  invalid_input: 400,
  quota_exhausted: 429,
  no_route: 422,
  too_far: 422,
  provider_unavailable: 502,
  // Our Yandex key is wrong: the server is at fault, not the caller.
  auth: 502,
  not_found: 404,
};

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
    return json({ error: error.toJson() }, STATUS[error.code]);
  }
  return json({ error: internalError(error) }, 500);
}

/** The JSON body checked against the tool's input schema, or the 400 answer to send back. Input errors never reach a tool or create a task. */
async function readInput<S extends z.ZodObject>(schema: S, request: Request): Promise<{ args: z.output<S> } | { response: Response }> {
  let body: unknown = {};
  const raw = await request.text();
  if (raw.trim()) {
    try { body = JSON.parse(raw) as unknown; }
    catch { return { response: invalidInput('Некорректный JSON.') }; }
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join('.') || '(корень)'}: ${issue.message}`);
    return { response: invalidInput(issues.join('; ')) };
  }
  return { args: parsed.data };
}

async function callTool(app: App, tool: BoundTool, request: Request): Promise<Response> {
  const input = await readInput(tool.input, request);
  if ('response' in input) return input.response;
  try {
    // 202: the calculation has only started. It is left to run in the app, so this answer does not wait for it.
    if (tool.task) return json(app.tasks.start(tool, input.args).data, 202);
    const result = await tool.call(input.args);
    if (!tool.image) return json(result.data);
    if (!result.image) throw new Error(`Инструмент ${tool.name} объявил картинку, но не вернул её`);
    return new Response(result.image, { status: 200, headers: { 'content-type': 'image/png' } });
  } catch (error) {
    return toolFailure(error);
  }
}

async function taskStatus(app: App, request: Request): Promise<Response> {
  const input = await readInput(taskStatusInput, request);
  if ('response' in input) return input.response;
  try {
    return json(app.tasks.status(input.args.task_id).data);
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
          const isTaskStatus = name === TASK_STATUS_NAME && app.taskTools.length > 0;
          if (isTaskStatus) return request.method === 'POST' ? await taskStatus(app, request) : json({ error: { code: 'method_not_allowed', message: 'Метод не поддерживается.' } }, 405, { allow: 'POST' });
          if (tool) return request.method === 'POST' ? await callTool(app, tool, request) : json({ error: { code: 'method_not_allowed', message: 'Метод не поддерживается.' } }, 405, { allow: 'POST' });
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
