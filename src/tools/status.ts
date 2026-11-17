import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { Report } from '../report.ts';

const output = z.object({
  modules: z.array(z.object({ id: z.string(), enabled: z.boolean(), reason: z.string().optional() })),
  tools: z.array(z.object({ name: z.string(), available: z.boolean(), module: z.string().optional(), reason: z.string().optional() })),
  summary: z.string(),
});

/**
 * maps_status есть всегда. Сводка о выключенном стоит прямо в описании: описание инструмента
 * видит любая модель, а instructions сервера показывают не все клиенты.
 */
export function registerStatus(server: McpServer, report: Report): void {
  server.registerTool(
    'maps_status',
    {
      title: 'Состояние сервера карт',
      description: `Какие модули карт включены, какие инструменты недоступны и почему. Сейчас: ${report.summary}`,
      outputSchema: output,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => ({ content: [{ type: 'text', text: report.summary }], structuredContent: report }),
  );
}
