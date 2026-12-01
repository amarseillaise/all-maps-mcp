import * as z from 'zod/v4';
import type { BoundTool } from './tool.ts';

/** task_status needs no module, so it is not a ToolDef: every transport serves it directly, like maps_status. */
export const TASK_STATUS_NAME = 'task_status';
export const TASK_STATUS_TITLE = 'Состояние расчёта';

export const taskStatusInput = z.object({
  task_id: z.string().min(1).describe('task_id из ответа инструмента, запустившего расчёт, например «0b6f2c1e-8d4a-4f3b-9a57-2d1c6e9b7a10»'),
});

const taskId = z.string().describe('Номер расчёта: по нему спрашивают состояние');

/** What a task tool answers at once instead of its result. */
export const taskStartedOutput = z.object({
  task_id: taskId,
  status: z.literal('working').describe('Расчёт идёт; результат придёт через task_status'),
});

const errorOutput = z.object({
  code: z.string().describe('Код ошибки, например no_route'),
  message: z.string(),
  module: z.string().optional(),
  hint: z.string().optional().describe('Что сделать, чтобы расчёт удался'),
  point_ids: z.array(z.string()).optional().describe('id точек, из-за которых расчёт не удался'),
});

/**
 * The result is the output of the task tools: one schema as it is, several as a union.
 * The root is an object because MCP requires it; this way the result shape is also documented in OpenAPI.
 */
export function taskStatusOutput(taskTools: readonly BoundTool[]) {
  const [first, second, ...rest] = taskTools.map((tool) => tool.output);
  if (!first) throw new Error('task_status описывается только при наличии инструмента-задачи');
  const result = second ? z.union([first, second, ...rest]) : first;
  return z.object({
    task_id: taskId,
    status: z.enum(['working', 'completed', 'failed']).describe('working — идёт, completed — готово, failed — расчёт не удался'),
    result: result.optional().describe('Только при completed: ровно то, что инструмент вернул бы сам'),
    error: errorOutput.optional().describe('Только при failed: почему расчёт не удался'),
  });
}

export function taskStatusDescription(taskTools: readonly BoundTool[]): string {
  const names = taskTools.map((tool) => tool.name).join(', ');
  return (
    `Состояние и результат расчёта, запущенного инструментом: ${names}. Вызывайте с task_id из его ответа, ` +
    'первый раз через несколько секунд и далее каждые несколько секунд, пока статус working. ' +
    'completed — в result готовый результат; failed — в error причина и подсказка, расчёт не удался и сам не повторится. ' +
    'Результат хранится час после завершения; если расчёт забыт или task_id неверен, ответит not_found — расчёт детерминирован, его можно просто запустить заново. ' +
    'Пример: { task_id: "0b6f2c1e-8d4a-4f3b-9a57-2d1c6e9b7a10" }.'
  );
}
