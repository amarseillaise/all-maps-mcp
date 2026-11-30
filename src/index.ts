import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import pkg from '../package.json' with { type: 'json' };
import { MODULES, TOOLS } from './catalog.ts';
import { reportLines } from './report.ts';
import { type App, createApp } from './app.ts';
import { createMcpServer } from './mcp.ts';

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
    log: process.env.MAPS_MCP_DEBUG ? log : undefined,
  });
} catch (error) {
  log(`ошибка настройки: ${(error as Error).message}`);
  process.exit(1);
}

for (const line of reportLines(app.report)) log(line);
for (const q of app.quotas()) log(`бюджет ${q.module}: осталось ${q.left} из ${q.budget} до ${q.resetsAt}`);
if (process.argv.includes('--check')) process.exit(0);

serveStdio(() => createMcpServer(app));
