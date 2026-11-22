export type ModuleStatus = { id: string; enabled: true } | { id: string; enabled: false; reason: string };

export type ToolStatus = { name: string; available: true; module: string } | { name: string; available: false; reason: string };

/** What works and what is lost. Goes to the agent in maps_status and instructions; to a human, in stderr. */
export type Report = { modules: ModuleStatus[]; tools: ToolStatus[]; summary: string };

export function buildReport(modules: ModuleStatus[], tools: ToolStatus[]): Report {
  return { modules, tools, summary: summarize(modules, tools) };
}

function summarize(modules: ModuleStatus[], tools: ToolStatus[]): string {
  const off = modules.flatMap((m) => (m.enabled ? [] : [`${m.id} (${m.reason})`]));

  const lostByReason = new Map<string, string[]>();
  for (const tool of tools) {
    if (!tool.available) lostByReason.set(tool.reason, [...(lostByReason.get(tool.reason) ?? []), tool.name]);
  }
  const lost = [...lostByReason].map(([reason, names]) => `${names.join(', ')} — ${reason}`);

  if (off.length === 0 && lost.length === 0) return 'Все модули включены, все инструменты доступны.';
  return [off.length ? `Выключены модули: ${off.join('; ')}.` : '', lost.length ? `Недоступны инструменты: ${lost.join('; ')}.` : '']
    .filter(Boolean)
    .join(' ');
}

/** The report line by line: for stderr at startup and for `bun run check`. */
export function reportLines(report: Report): string[] {
  return [
    ...report.modules.map((m) => (m.enabled ? `модуль ${m.id}: включён` : `модуль ${m.id}: ВЫКЛЮЧЕН — ${m.reason}`)),
    ...report.tools.map((t) => (t.available ? `инструмент ${t.name}: ${t.module}` : `инструмент ${t.name}: НЕДОСТУПЕН — ${t.reason}`)),
    `итог: ${report.summary}`,
  ];
}
