import { afterEach } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import type { MapsModule } from '../src/modules.ts';
import type { Fetch } from '../src/platform/http.ts';
import { type App, createApp, type Env } from '../src/server.ts';
import type { ToolDef } from '../src/tools/tool.ts';

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

export function testApp(options: { modules: MapsModule[]; tools: ToolDef[]; env?: Env; fetch?: Fetch; stateDir?: string }): App {
  // Своя временная папка на каждый сервер: тесты не трогают ~/.maps-mcp и не делят счётчики.
  const stateDir = mkdtempSync(join(tmpdir(), 'maps-test-'));
  cleanups.push(async () => rmSync(stateDir, { recursive: true, force: true }));
  return createApp({ env: {}, version: '0.0.0-test', userAgent: 'maps-mcp/test', stateDir, ...options });
}

/** Настоящий MCP-клиент, подключённый к серверу в том же процессе: без сети и без портов. */
export async function connect(app: App): Promise<Client> {
  const handler = createMcpHandler(app.createServer);
  const transport = new StreamableHTTPClientTransport(new URL('http://maps.test/mcp'), {
    fetch: (url, init) => handler.fetch(new Request(String(url), init)),
  });
  const client = new Client({ name: 'test', version: '0' }, { versionNegotiation: { mode: 'auto' } });
  await client.connect(transport);
  cleanups.push(async () => {
    await client.close();
    await handler.close();
  });
  return client;
}

/** Текст первого блока ответа инструмента. */
export function textOf(result: { content?: unknown }): string {
  return (result.content as { type: string; text: string }[])[0]?.text ?? '';
}
