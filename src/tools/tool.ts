import type { McpServer, StandardSchemaWithJSON } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { MapsError } from '../domain/errors.ts';
import type { BoundCapabilities, Capabilities, CapabilityId, ModuleInfo } from '../modules.ts';

/**
 * A zod object schema compatible with the SDK. A concrete z.object(...) satisfies it; the constraint is needed
 * so that a tool's schema can be passed to server.registerTool.
 */
type Schema = z.ZodObject & StandardSchemaWithJSON;

/** A tool in the catalog: which capability it needs and how to register it. */
export type ToolDef = {
  name: string;
  requires: CapabilityId;
  register(server: McpServer, capabilities: BoundCapabilities): void;
};

export type ToolConfig<In extends Schema, Out extends Schema> = {
  title: string;
  /** The only documentation the agent sees: what it does, when to call it, an example. */
  description: string;
  input: In;
  /** Without source and attribution: register adds them. */
  output: Out;
};

/** Handler: argument types come from input, data types from output. image is a PNG, sent to the agent as a separate block. */
export type ToolRun<In extends Schema, Out extends Schema> = (args: z.output<In>) => Promise<{ data: z.input<Out>; text: string; image?: Uint8Array }>;

export type ToolBuilder = {
  /** The module that serves the tool. */
  module: ModuleInfo;
  register<In extends Schema, Out extends Schema>(config: ToolConfig<In, Out>, run: ToolRun<In, Out>): void;
};

/**
 * Declares a tool that needs the `requires` capability. build receives the module's port
 * and registers the tool through tool.register: this way the name, annotations, source and attribution
 * are set in one place, and response data is checked against the output schema already at compile time.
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
  // Schemas are widened to the SDK type: its callback is described by a conditional type that TypeScript does not resolve
  // for a generic In. Argument and data types for run still come from zod.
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
        // MapsError is an error the agent can read and fix. Anything else is a bug, which the SDK will format.
        if (!(error instanceof MapsError)) throw error;
        return { content: [{ type: 'text', text: error.toText() }], isError: true };
      }
    },
  );
}

/** All tools only read data; some call external services. */
const READ_ONLY = { readOnlyHint: true, openWorldHint: true } as const;

const sourceFields = {
  source: z.string().describe('Модуль, который ответил, например nominatim'),
  attribution: z.string().describe('Подпись источника данных'),
};

export const pointSchema = z.object({
  lat: z.number().min(-90).max(90).describe('Широта, например 55.7539'),
  lon: z.number().min(-180).max(180).describe('Долгота, например 37.6208'),
});
