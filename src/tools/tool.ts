import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { MapsError } from '../domain/errors.ts';
import type { Bound, BoundCapabilities, Capabilities, CapabilityId, ModuleInfo } from '../modules.ts';

/** Инструмент в каталоге: какая возможность ему нужна и как его зарегистрировать. */
export type ToolDef = {
  name: string;
  requires: CapabilityId;
  register(server: McpServer, capabilities: BoundCapabilities): void;
};

/** Объявляет инструмент, которому нужна возможность `requires`. */
export function defineTool<C extends CapabilityId>(
  name: string,
  requires: C,
  register: (server: McpServer, capability: Bound<Capabilities[C]>) => void,
): ToolDef {
  return {
    name,
    requires,
    register(server, capabilities) {
      const capability = capabilities[requires];
      if (!capability) throw new Error(`Инструмент ${name} зарегистрирован без возможности ${requires}`);
      register(server, capability);
    },
  };
}

/** Все инструменты только читают данные; часть ходит во внешние сервисы. */
export const READ_ONLY = { readOnlyHint: true, openWorldHint: true } as const;

export const pointSchema = z.object({
  lat: z.number().min(-90).max(90).describe('Широта, например 55.7539'),
  lon: z.number().min(-180).max(180).describe('Долгота, например 37.6208'),
});

/** Поля, которые есть в ответе каждого инструмента с модулем. */
export const sourceFields = {
  source: z.string().describe('Модуль, который ответил, например nominatim'),
  attribution: z.string().describe('Подпись источника данных'),
};

type Run<Args> = (args: Args) => Promise<{ data: Record<string, unknown>; text: string }>;

/**
 * Обработчик инструмента: результат превращает в ответ MCP с данными, текстом и источником,
 * а MapsError — в ошибку, которую агент прочитает и исправит. Прочие исключения — баг, их ловит SDK.
 */
export function handle<Args>(module: ModuleInfo, run: Run<Args>): (args: Args) => Promise<CallToolResult> {
  return async (args) => {
    try {
      const { data, text } = await run(args);
      return {
        content: [{ type: 'text', text: `${text}\n\nИсточник: ${module.attribution}.` }],
        structuredContent: { ...data, source: module.id, attribution: module.attribution },
      };
    } catch (error) {
      if (!(error instanceof MapsError)) throw error;
      return { content: [{ type: 'text', text: error.toText() }], isError: true };
    }
  };
}
