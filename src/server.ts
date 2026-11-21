import { join } from 'node:path';
import { McpServer } from '@modelcontextprotocol/server';
import {
  type Bound,
  type BoundCapabilities,
  type Capabilities,
  type CapabilityId,
  type MapsModule,
  type ModuleContext,
  settingFor,
} from './modules.ts';
import { createHttp, type Fetch } from './platform/http.ts';
import { createQuota, type Quota, type QuotaStatus } from './platform/quota.ts';
import { buildReport, type ModuleStatus, type Report, type ToolStatus } from './report.ts';
import { registerStatus } from './tools/status.ts';
import type { ToolDef } from './tools/tool.ts';

export type Env = Readonly<Record<string, string | undefined>>;

export type AppOptions = {
  env: Env;
  modules: readonly MapsModule[];
  tools: readonly ToolDef[];
  version: string;
  userAgent: string;
  /** Папка состояния сервера: здесь лежит quota.json. */
  stateDir: string;
  fetch?: Fetch;
  log?: (line: string) => void;
};

export type App = {
  report: Report;
  /** Остаток суточных бюджетов — на момент вызова, а не запуска. */
  quotas(): QuotaStatus[];
  /** Новый экземпляр MCP-сервера. Модули и их очереди запросов общие для всех экземпляров. */
  createServer(): McpServer;
};

const INTRO = 'Карты по России: Яндекс Карты и OpenStreetMap. Координаты — объект { lat, lon }.';

/**
 * Поднимает модули, связывает возможности с модулями и решает, какие инструменты доступны.
 * Ошибка в настройках (опечатка в имени модуля) — исключение: сервер не должен стартовать молча не таким.
 */
export function createApp(options: AppOptions): App {
  const setting = (name: string) => options.env[name]?.trim() || undefined;
  const quotas: Quota[] = [];
  const started = startModules(options, setting, quotas);
  const { capabilities, missing } = bindCapabilities(options, started, setting);

  const tools = options.tools.map((tool): ToolStatus => {
    const capability = capabilities[tool.requires];
    return capability
      ? { name: tool.name, available: true, module: capability.module.id }
      : // bindCapabilities проставляет причину для каждой возможности, которую не связал.
        { name: tool.name, available: false, reason: missing.get(tool.requires) as string };
  });
  const report = buildReport([...started.values()].map((m) => m.status), tools);

  return {
    report,
    quotas: () => quotas.map((quota) => quota.status()),
    createServer() {
      const server = new McpServer({ name: 'maps', version: options.version }, { instructions: `${INTRO} ${report.summary}` });
      registerStatus(server, report, () => quotas.map((quota) => quota.status()));
      for (const tool of options.tools) if (capabilities[tool.requires]) tool.register(server, capabilities);
      return server;
    },
  };
}

type Started = { module: MapsModule; status: ModuleStatus; provided: Partial<Capabilities> };

function startModules(options: AppOptions, setting: ModuleContext['setting'], quotas: Quota[]): Map<string, Started> {
  const ids = options.modules.map((m) => m.id);
  const disabled = (setting('MAPS_MCP_DISABLE') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const unknown = disabled.filter((id) => !ids.includes(id));
  if (unknown.length) throw new Error(`MAPS_MCP_DISABLE: нет модулей ${unknown.join(', ')}. Есть: ${ids.join(', ') || 'нет'}.`);

  const started = new Map<string, Started>();
  for (const module of options.modules) {
    if (disabled.includes(module.id)) {
      started.set(module.id, { module, status: { id: module.id, enabled: false, reason: 'выключен в MAPS_MCP_DISABLE' }, provided: {} });
      continue;
    }
    const context: ModuleContext = {
      setting,
      http: (http) => createHttp({ module: module.id, userAgent: options.userAgent, fetch: options.fetch, log: options.log, ...http }),
      quota: (budget) => {
        const quota = createQuota({ file: join(options.stateDir, 'quota.json'), module: module.id, budget });
        quotas.push(quota);
        return quota;
      },
    };
    const result = module.init(context);
    started.set(
      module.id,
      'disabled' in result
        ? { module, status: { id: module.id, enabled: false, reason: result.disabled }, provided: {} }
        : { module, status: { id: module.id, enabled: true }, provided: result },
    );
  }
  return started;
}

/**
 * Каждую возможность обслуживает ровно один модуль. Если её умеют несколько модулей,
 * модуль выбирается настройкой MAPS_MCP_<ВОЗМОЖНОСТЬ>. Выбранный модуль выключен — возможности нет:
 * подмены другим модулем не бывает.
 */
function bindCapabilities(options: AppOptions, started: Map<string, Started>, setting: ModuleContext['setting']) {
  const capabilities: BoundCapabilities = {};
  const missing = new Map<CapabilityId, string>();
  const wanted = new Set<CapabilityId>([...options.modules.flatMap((m) => m.provides), ...options.tools.map((t) => t.requires)]);

  for (const capability of wanted) {
    const candidates = options.modules.filter((m) => m.provides.includes(capability)).map((m) => m.id);
    const name = settingFor(capability);
    const chosen = setting(name);

    if (chosen && !candidates.includes(chosen)) {
      throw new Error(`${name}=${chosen}: такого модуля нет. Варианты: ${candidates.join(', ') || 'нет'}.`);
    }
    if (candidates.length === 0) {
      missing.set(capability, `нет модуля с возможностью ${capability}`);
      continue;
    }
    if (!chosen && candidates.length > 1) {
      missing.set(capability, `не задан ${name} (${candidates.join(' или ')})`);
      continue;
    }

    const moduleId = chosen ?? (candidates[0] as string);
    const entry = started.get(moduleId);
    if (!entry?.status.enabled) {
      missing.set(capability, `модуль ${moduleId} выключен`);
      continue;
    }
    const { id, attribution } = entry.module;
    assign(capabilities, capability, { module: { id, attribution }, port: portOf(entry, capability) });
  }
  return { capabilities, missing };
}

function portOf<C extends CapabilityId>(entry: Started, capability: C): Capabilities[C] {
  const port = entry.provided[capability];
  if (!port) throw new Error(`Модуль ${entry.module.id} объявил ${capability}, но не отдал её`);
  return port;
}

function assign<C extends CapabilityId>(target: BoundCapabilities, capability: C, value: Bound<Capabilities[C]>): void {
  // TypeScript не связывает обобщённый ключ с типом значения при записи; соответствие гарантирует сигнатура.
  (target as Record<CapabilityId, unknown>)[capability] = value;
}
