import * as z from 'zod/v4';
import type { QuotaStatus } from '../platform/quota.ts';
import type { Report } from '../report.ts';
import type { ToolResult } from './tool.ts';

/** maps_status needs no module, so it is not a ToolDef: every transport serves it directly. */
export const statusOutput = z.object({
  modules: z.array(z.object({ id: z.string(), enabled: z.boolean(), reason: z.string().optional() })),
  tools: z.array(z.object({ name: z.string(), available: z.boolean(), module: z.string().optional(), reason: z.string().optional() })),
  summary: z.string(),
  quotas: z
    .array(z.object({ module: z.string(), used: z.number(), budget: z.number(), left: z.number(), resets_at: z.string() }))
    .describe('Суточные бюджеты запросов; исчерпанный модуль отвечает quota_exhausted до сброса'),
});

export const STATUS_TITLE = 'Состояние сервера карт';

/** The summary of what is disabled goes into the description: any model sees tool descriptions. */
export function statusDescription(report: Report): string {
  return `Какие модули карт включены, какие инструменты недоступны и почему. Сейчас: ${report.summary}`;
}

/** Quotas are read at call time, not at startup. */
export function statusResult(report: Report, quotas: QuotaStatus[]): ToolResult {
  const current = quotas.map(({ resetsAt, ...quota }) => ({ ...quota, resets_at: resetsAt }));
  const lines = current.map((q) => `${q.module}: осталось ${q.left} из ${q.budget} запросов до ${q.resets_at}`);
  const data: z.input<typeof statusOutput> = { ...report, quotas: current };
  return { data, text: [report.summary, ...lines].join('\n') };
}
