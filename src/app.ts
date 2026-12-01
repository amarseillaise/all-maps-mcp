import { join } from 'node:path';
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
import { createTaskStore, type TaskStore } from './tasks.ts';
import { statusResult } from './tools/status.ts';
import type { BoundTool, ToolDef, ToolResult } from './tools/tool.ts';

export type Env = Readonly<Record<string, string | undefined>>;

export type AppOptions = {
  env: Env;
  modules: readonly MapsModule[];
  tools: readonly ToolDef[];
  version: string;
  userAgent: string;
  /** Server state folder: quota.json lives here. */
  stateDir: string;
  fetch?: Fetch;
  log?: (line: string) => void;
  debug?: boolean;
  /** The clock for task expiry; tests move it instead of waiting. */
  now?: () => number;
};

export type App = {
  report: Report;
  /** Remaining daily budgets, as of the call rather than the startup. */
  quotas(): QuotaStatus[];
  version: string;
  /** Available tools bound to their modules, in catalog order. Modules and their request queues are shared by all callers. */
  tools: readonly BoundTool[];
  /**
   * Tasks of the task tools. They live in the app, not in a transport: an MCP server is built anew for each session,
   * and a task started over REST must be visible over MCP and back.
   */
  tasks: TaskStore;
  /** The bound tools that start as a task; task_status is served only when there is at least one. */
  taskTools: readonly BoundTool[];
  /** The maps_status answer as of the call. */
  status(): ToolResult;
};

/**
 * Starts the modules, binds capabilities to modules, and decides which tools are available.
 * A configuration error (e.g. a typo in a module name) throws: the server must not start silently misconfigured.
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
      : // bindCapabilities sets a reason for each capability it did not bind.
        { name: tool.name, available: false, reason: missing.get(tool.requires) as string };
  });
  // Binding happens once at startup: a tool that cannot be built is a configuration error, not a failure on first call.
  const bound = options.tools.filter((tool) => capabilities[tool.requires]).map((tool) => tool.bind(capabilities));
  const report = buildReport([...started.values()].map((m) => m.status), tools);

  return {
    report,
    quotas: () => quotas.map((quota) => quota.status()),
    version: options.version,
    tools: bound,
    tasks: createTaskStore({ now: options.now }),
    taskTools: bound.filter((tool) => tool.task),
    status: () => statusResult(report, quotas.map((quota) => quota.status())),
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
      http: (http) => createHttp({ module: module.id, userAgent: options.userAgent, fetch: options.fetch, log: options.debug ? options.log : undefined, ...http }),
      log: (line) => options.log?.(`${module.id}: ${line}`),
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
 * Each capability is served by exactly one module. If several modules support it,
 * the module is picked by the MAPS_MCP_<CAPABILITY> setting. If the chosen module is disabled, the capability is absent:
 * it is never replaced by another module.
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
  // TypeScript does not link the generic key to the value type on write; the signature guarantees the match.
  (target as Record<CapabilityId, unknown>)[capability] = value;
}
