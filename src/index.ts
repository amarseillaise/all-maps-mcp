import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import pkg from '../package.json' with { type: 'json' };
import { MODULES, TOOLS } from './catalog.ts';
import { reportLines } from './report.ts';
import { type App, createApp } from './app.ts';
import { createMcpServer } from './mcp.ts';
import { createHttpHandler } from './http.ts';

// .env is looked up next to the server, not in the current folder: a client may start the server from anywhere.
// Environment variables from the client config take precedence over .env: loadEnvFile does not overwrite them.
const envFile = join(import.meta.dir, '..', '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

// stdout carries the MCP protocol, so all human-readable output goes to stderr.
const log = (line: string) => console.error(`[maps] ${line}`);
const contact = process.env.MAPS_MCP_CONTACT?.trim();

let app: App;
try {
  app = createApp({
    env: process.env,
    modules: MODULES,
    tools: TOOLS,
    version: pkg.version,
    // Nominatim and FOSSGIS usage policies require a User-Agent that identifies the application.
    userAgent: `maps-mcp/${pkg.version} (${contact || 'personal MCP server'})`,
    stateDir: process.env.MAPS_MCP_STATE_DIR?.trim() || join(homedir(), '.maps-mcp'),
    log,
    debug: Boolean(process.env.MAPS_MCP_DEBUG),
  });
} catch (error) {
  log(`ошибка настройки: ${(error as Error).message}`);
  process.exit(1);
}

for (const line of reportLines(app.report)) log(line);
for (const q of app.quotas()) log(`бюджет ${q.module}: осталось ${q.left} из ${q.budget} до ${q.resetsAt}`);
if (process.argv.includes('--check')) process.exit(0);
if (process.argv.includes('--http')) {
  const token = process.env.MAPS_MCP_HTTP_TOKEN?.trim();
  if (!token || token.length < 32) {
    log('Для HTTP режима задайте MAPS_MCP_HTTP_TOKEN длиной не менее 32 символов (например: openssl rand -hex 32).');
    process.exit(1);
  }
  const rawPort = process.env.MAPS_MCP_HTTP_PORT?.trim() || '8787';
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    log('MAPS_MCP_HTTP_PORT должен быть целым числом от 1 до 65535.');
    process.exit(1);
  }
  const handler = createHttpHandler(app, { token });
  Bun.serve({
    hostname: '127.0.0.1',
    port,
    // Bun otherwise drops unanswered requests after 10 seconds, and a call queued behind a module's 1 request/second throttle can wait longer.
    idleTimeout: 0,
    fetch: handler.fetch,
  });
  log(`HTTP: http://127.0.0.1:${port} — REST /v1, MCP /mcp, OpenAPI /openapi.json`);
} else {
  serveStdio(() => createMcpServer(app));
}
