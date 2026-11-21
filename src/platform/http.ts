import type * as z from 'zod/v4';
import { type ErrorCode, MapsError } from '../domain/errors.ts';
import { createThrottle, type Throttle } from './throttle.ts';

export type Fetch = (url: URL, init: RequestInit) => Promise<Response>;

/** Ошибка без имени модуля: его подставит HTTP-клиент. */
export type ErrorInfo = { code: ErrorCode; message: string; hint?: string };

/** Разбор неуспешного ответа конкретным сервисом. undefined — стандартный разбор по HTTP-статусу. */
export type ErrorMapper = (status: number, body: unknown) => ErrorInfo | undefined;

export type JsonRequest<T> = {
  /** Схема успешного ответа. Обязательна: ответ внешнего сервиса проверяется на границе. */
  schema: z.ZodType<T>;
  /** Если задано — POST с JSON, иначе GET. */
  body?: unknown;
  onError?: ErrorMapper;
};

/** HTTP-клиент одного модуля. Все его ошибки подписаны именем модуля. */
export type BytesRequest = {
  /** Ожидаемый тип ответа, например image/png. На ошибку сервисы часто отвечают текстом с HTTP 200. */
  contentType: string;
  onError?: ErrorMapper;
};

export type Http = {
  json<T>(url: URL, request: JsonRequest<T>): Promise<T>;
  /** GET двоичного ответа — например, картинки карты. */
  bytes(url: URL, request: BytesRequest): Promise<Uint8Array>;
};

export type HttpOptions = {
  module: string;
  userAgent: string;
  timeoutMs?: number;
  /** Если задано — запросы идут по одному и не чаще, чем раз в столько миллисекунд. */
  minIntervalMs?: number;
  fetch?: Fetch;
  log?: (line: string) => void;
};

const DEFAULT_TIMEOUT_MS = 10_000;

export function createHttp(options: HttpOptions): Http {
  const { module, userAgent, timeoutMs = DEFAULT_TIMEOUT_MS, fetch: doFetch = fetch, log } = options;
  const throttle: Throttle = options.minIntervalMs ? createThrottle(options.minIntervalMs) : (task) => task();
  const fail = (info: ErrorInfo) => new MapsError(info.code, info.message, { module, hint: info.hint });

  async function send(url: URL, request: { body?: unknown; accept: string }): Promise<Response> {
    const method = request.body === undefined ? 'GET' : 'POST';
    const headers: Record<string, string> = { 'User-Agent': userAgent, Accept: request.accept };
    if (method === 'POST') headers['Content-Type'] = 'application/json';
    const started = Date.now();
    try {
      const response = await doFetch(url, {
        method,
        headers,
        body: method === 'POST' ? JSON.stringify(request.body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
      // В журнал — только хост и путь: в параметрах запроса бывают ключи.
      log?.(`${module} ${method} ${url.host}${url.pathname} → ${response.status} за ${Date.now() - started} мс`);
      return response;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'TimeoutError') {
        throw fail({ code: 'provider_unavailable', message: `сервис не ответил за ${timeoutMs / 1000} с.`, hint: 'Повторите запрос позже.' });
      }
      throw fail({ code: 'provider_unavailable', message: `сервис недоступен: ${(error as Error).message}.`, hint: 'Повторите запрос позже.' });
    }
  }

  return {
    json: (url, request) =>
      throttle(async () => {
        const response = await send(url, { body: request.body, accept: 'application/json' });
        const text = await response.text();
        const body = parseJson(text);
        if (!response.ok) throw fail(request.onError?.(response.status, body ?? text) ?? errorForStatus(response.status));
        if (body === undefined) throw fail({ code: 'provider_unavailable', message: 'сервис вернул ответ не в JSON.' });
        const parsed = request.schema.safeParse(body);
        if (!parsed.success) {
          const issue = parsed.error.issues[0];
          const where = issue?.path.length ? `поле ${issue.path.join('.')}: ` : '';
          throw fail({
            code: 'provider_unavailable',
            message: `сервис вернул ответ неожиданного формата (${where}${issue?.message ?? 'не по схеме'}).`,
            hint: 'Похоже, изменился API сервиса; это нужно чинить в сервере.',
          });
        }
        return parsed.data;
      }),

    bytes: (url, request) =>
      throttle(async () => {
        const response = await send(url, { accept: request.contentType });
        if (!response.ok) {
          const text = await response.text();
          throw fail(request.onError?.(response.status, parseJson(text) ?? text) ?? errorForStatus(response.status));
        }
        const type = response.headers.get('content-type') ?? '';
        if (!type.startsWith(request.contentType)) {
          throw fail({ code: 'provider_unavailable', message: `сервис вернул ${type || 'ответ без типа'} вместо ${request.contentType}.` });
        }
        return new Uint8Array(await response.arrayBuffer());
      }),
  };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function errorForStatus(status: number): ErrorInfo {
  if (status === 401 || status === 403) {
    return { code: 'auth', message: `сервис отклонил ключ (HTTP ${status}).`, hint: 'Проверьте ключ в .env.' };
  }
  if (status === 429) {
    return { code: 'provider_unavailable', message: 'слишком много запросов (HTTP 429).', hint: 'Повторите запрос позже.' };
  }
  return { code: 'provider_unavailable', message: `сервис вернул HTTP ${status}.`, hint: 'Повторите запрос позже.' };
}
