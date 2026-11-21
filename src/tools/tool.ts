import type { McpServer, StandardSchemaWithJSON } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { MapsError } from '../domain/errors.ts';
import type { BoundCapabilities, Capabilities, CapabilityId, ModuleInfo } from '../modules.ts';

/**
 * Схема объекта zod, совместимая с SDK. Конкретная z.object(...) ей удовлетворяет; ограничение нужно,
 * чтобы схему инструмента можно было передать в server.registerTool.
 */
type Schema = z.ZodObject & StandardSchemaWithJSON;

/** Инструмент в каталоге: какая возможность ему нужна и как его зарегистрировать. */
export type ToolDef = {
  name: string;
  requires: CapabilityId;
  register(server: McpServer, capabilities: BoundCapabilities): void;
};

export type ToolConfig<In extends Schema, Out extends Schema> = {
  title: string;
  /** Единственная документация, которую видит агент: что делает, когда звать, пример. */
  description: string;
  input: In;
  /** Без source и attribution — их добавляет register. */
  output: Out;
};

/** Обработчик: типы аргументов — из input, типы данных — из output. image — PNG, уходит агенту отдельным блоком. */
export type ToolRun<In extends Schema, Out extends Schema> = (args: z.output<In>) => Promise<{ data: z.input<Out>; text: string; image?: Uint8Array }>;

export type ToolBuilder = {
  /** Модуль, который обслуживает инструмент. */
  module: ModuleInfo;
  register<In extends Schema, Out extends Schema>(config: ToolConfig<In, Out>, run: ToolRun<In, Out>): void;
};

/**
 * Объявляет инструмент, которому нужна возможность `requires`. build получает порт модуля
 * и регистрирует инструмент через tool.register: так имя, аннотации, source и attribution
 * задаются в одном месте, а данные ответа сверяются с выходной схемой ещё при компиляции.
 */
export function defineTool<C extends CapabilityId>(
  name: string,
  requires: C,
  build: (tool: ToolBuilder, port: Capabilities[C]) => void,
): ToolDef {
  return {
    name,
    requires,
    register(server, capabilities) {
      const capability = capabilities[requires];
      if (!capability) throw new Error(`Инструмент ${name} зарегистрирован без возможности ${requires}`);
      build(builder(server, name, capability.module), capability.port);
    },
  };
}

function builder(server: McpServer, name: string, module: ModuleInfo): ToolBuilder {
  return { module, register: (config, run) => registerTool(server, name, module, config, run) };
}

function registerTool<In extends Schema, Out extends Schema>(
  server: McpServer,
  name: string,
  module: ModuleInfo,
  config: ToolConfig<In, Out>,
  run: ToolRun<In, Out>,
): void {
  // Схемы расширены до типа SDK: его колбэк описан условным типом, который TypeScript не раскрывает
  // для обобщённого In. Типы аргументов и данных для run всё равно берутся из zod.
  const inputSchema: StandardSchemaWithJSON = config.input;
  const outputSchema: StandardSchemaWithJSON = config.output.extend(sourceFields);
  server.registerTool(
    name,
    { title: config.title, description: config.description, inputSchema, outputSchema, annotations: READ_ONLY },
    async (args) => {
      try {
        const { data, text, image } = await run(args as z.output<In>);
        return {
          content: [
            { type: 'text', text: `${text}\n\nИсточник: ${module.attribution}.` },
            ...(image ? [{ type: 'image' as const, data: Buffer.from(image).toString('base64'), mimeType: 'image/png' }] : []),
          ],
          structuredContent: { ...data, source: module.id, attribution: module.attribution },
        };
      } catch (error) {
        // MapsError — ошибка, которую агент прочитает и исправит. Прочее — баг, его оформит SDK.
        if (!(error instanceof MapsError)) throw error;
        return { content: [{ type: 'text', text: error.toText() }], isError: true };
      }
    },
  );
}

/** Все инструменты только читают данные; часть ходит во внешние сервисы. */
const READ_ONLY = { readOnlyHint: true, openWorldHint: true } as const;

const sourceFields = {
  source: z.string().describe('Модуль, который ответил, например nominatim'),
  attribution: z.string().describe('Подпись источника данных'),
};

export const pointSchema = z.object({
  lat: z.number().min(-90).max(90).describe('Широта, например 55.7539'),
  lon: z.number().min(-180).max(180).describe('Долгота, например 37.6208'),
});
