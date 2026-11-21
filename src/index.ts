import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import pkg from '../package.json' with { type: 'json' };
import { MODULES, TOOLS } from './catalog.ts';
import { reportLines } from './report.ts';
import { type App, createApp } from './server.ts';

// .env ищем рядом с сервером, а не в текущей папке: клиент может запускать сервер откуда угодно.
// Переменные окружения из конфига клиента важнее .env — loadEnvFile их не перезаписывает.
const envFile = join(import.meta.dir, '..', '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

// stdout занят протоколом MCP, всё человеческое — в stderr.
const log = (line: string) => console.error(`[maps] ${line}`);
const contact = process.env.MAPS_MCP_CONTACT?.trim();

let app: App;
try {
  app = createApp({
    env: process.env,
    modules: MODULES,
    tools: TOOLS,
    version: pkg.version,
    // Правила Nominatim и FOSSGIS требуют User-Agent, по которому видно приложение.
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

serveStdio(app.createServer);
