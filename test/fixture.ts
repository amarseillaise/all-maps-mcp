import { join } from 'node:path';
import type { Fetch } from '../src/platform/http.ts';

type Recorded = { status: number; contentType?: string; body: unknown };

/** Записанный ответ сервиса (bun run fixtures) как настоящий Response: тот же статус, тип и тело. */
export async function fixtureResponse(name: string): Promise<Response> {
  const record = (await Bun.file(join(import.meta.dir, 'fixtures', `${name}.json`)).json()) as Recorded;
  const headers = { 'Content-Type': record.contentType || 'application/json' };
  const body = record.body as { file?: string } | string;
  if (typeof body === 'object' && body !== null && 'file' in body && body.file) {
    const png = await Bun.file(join(import.meta.dir, 'fixtures', name.split('/')[0] ?? '', body.file)).arrayBuffer();
    return new Response(png, { status: record.status, headers });
  }
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: record.status, headers });
}

/** fetch, который отдаёт записанный ответ и запоминает запрошенные адреса. */
export function fixtureFetch(name: string): Fetch & { urls: URL[] } {
  const urls: URL[] = [];
  const fetch = async (url: URL) => {
    urls.push(url);
    return fixtureResponse(name);
  };
  return Object.assign(fetch, { urls });
}

/** Счётчик-заглушка: считает списания, без файла. */
export function countingQuota() {
  let taken = 0;
  return {
    take: () => void taken++,
    status: () => ({ module: 'test', used: taken, budget: 1_000, left: 1_000 - taken, resetsAt: '' }),
    get taken() {
      return taken;
    },
  };
}
