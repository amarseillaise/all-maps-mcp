import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { QuotaStatus } from '../platform/quota.ts';
import type { Report } from '../report.ts';

const output = z.object({
  modules: z.array(z.object({ id: z.string(), enabled: z.boolean(), reason: z.string().optional() })),
  tools: z.array(z.object({ name: z.string(), available: z.boolean(), module: z.string().optional(), reason: z.string().optional() })),
  summary: z.string(),
  quotas: z
    .array(z.object({ module: z.string(), used: z.number(), budget: z.number(), left: z.number(), resets_at: z.string() }))
    .describe('Суточные бюджеты запросов; исчерпанный модуль отвечает quota_exhausted до сброса'),
});

/**
 * maps_status is always present. The summary of what is disabled goes right into the description: the tool description
 * is seen by any model, while not every client shows the server's instructions.
 */
export function registerStatus(server: McpServer, report: Report, quotas: () => QuotaStatus[]): void {
  server.registerTool(
    'maps_status',
    {
      title: 'Состояние сервера карт',
      description: `Какие модули карт включены, какие инструменты недоступны и почему. Сейчас: ${report.summary}`,
      outputSchema: output,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const current = quotas().map(({ resetsAt, ...quota }) => ({ ...quota, resets_at: resetsAt }));
      const lines = current.map((q) => `${q.module}: осталось ${q.left} из ${q.budget} запросов до ${q.resets_at}`);
      return { content: [{ type: 'text', text: [report.summary, ...lines].join('\n') }], structuredContent: { ...report, quotas: current } };
    },
  );
}
