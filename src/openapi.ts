import * as z from 'zod/v4';
import type { App } from './app.ts';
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
          '200': {
            description: 'Успешный ответ',
            content: tool.image
              ? { 'image/png': { schema: { type: 'string', format: 'binary' } } }
              : { 'application/json': { schema: z.toJSONSchema(tool.output, { io: 'output' }) } },
          },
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
