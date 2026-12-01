import * as z from 'zod/v4';
import type { App } from './app.ts';
import { TASK_STATUS_NAME, TASK_STATUS_TITLE, taskStartedOutput, taskStatusDescription, taskStatusInput, taskStatusOutput } from './tools/task-status.ts';
import { statusOutput, STATUS_TITLE, statusDescription } from './tools/status.ts';

const errorSchema = {
  type: 'object',
  required: ['error'],
  properties: {
    error: {
      type: 'object',
      required: ['code', 'message'],
      properties: {
        code: { type: 'string' },
        message: { type: 'string' },
        module: { type: 'string' },
        hint: { type: 'string' },
        point_ids: { type: 'array', items: { type: 'string' } },
      },
    },
  },
} as const;

/** Generate docs from the bound schemas so provider-specific enums stay accurate. */
export function createOpenApi(app: App): Record<string, unknown> {
  const paths: Record<string, unknown> = {};
  for (const tool of app.tools) {
    paths[`/v1/${tool.name}`] = {
      post: {
        summary: tool.title,
        description: tool.description,
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: z.toJSONSchema(tool.input, { io: 'input' }) } },
        },
        responses: {
          ...(tool.task
            ? { '202': { description: 'Расчёт запущен; результат приходит из POST /v1/task_status', content: { 'application/json': { schema: z.toJSONSchema(taskStartedOutput, { io: 'output' }) } } } }
            : {
                '200': {
                  description: 'Успешный ответ',
                  content: tool.image
                    ? { 'image/png': { schema: { type: 'string', format: 'binary' } } }
                    : { 'application/json': { schema: z.toJSONSchema(tool.output, { io: 'output' }) } },
                },
              }),
          default: { description: 'Ошибка', content: { 'application/json': { schema: errorSchema } } },
        },
      },
    };
  }
  if (app.taskTools.length > 0) {
    paths[`/v1/${TASK_STATUS_NAME}`] = {
      post: {
        summary: TASK_STATUS_TITLE,
        description: taskStatusDescription(app.taskTools),
        security: [{ bearerAuth: [] }],
        requestBody: { required: true, content: { 'application/json': { schema: z.toJSONSchema(taskStatusInput, { io: 'input' }) } } },
        responses: {
          '200': { description: 'Состояние расчёта, в том числе завершившегося ошибкой', content: { 'application/json': { schema: z.toJSONSchema(taskStatusOutput(app.taskTools), { io: 'output' }) } } },
          '404': { description: 'Расчёт не найден или забыт: его можно запустить заново', content: { 'application/json': { schema: errorSchema } } },
          default: { description: 'Ошибка', content: { 'application/json': { schema: errorSchema } } },
        },
      },
    };
  }
  paths['/v1/status'] = {
    get: {
      summary: STATUS_TITLE,
      description: statusDescription(app.report),
      security: [{ bearerAuth: [] }],
      responses: {
        '200': { description: 'Состояние сервера', content: { 'application/json': { schema: z.toJSONSchema(statusOutput, { io: 'output' }) } } },
        default: { description: 'Ошибка', content: { 'application/json': { schema: errorSchema } } },
      },
    },
  };
  return {
    openapi: '3.1.0',
    info: { title: 'Maps API', version: app.version },
    paths,
    components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' } } },
  };
}
