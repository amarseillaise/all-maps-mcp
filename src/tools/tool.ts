import * as z from 'zod/v4';
import type { BoundCapabilities, Capabilities, CapabilityId, ModuleInfo } from '../modules.ts';

type Schema = z.ZodObject;

/** A tool in the catalog: which capability it needs and how to bind it to the module that serves it. */
export type ToolDef = {
  name: string;
  requires: CapabilityId;
  /** Throws if the capability is not bound: the caller checks it first. */
  bind(capabilities: BoundCapabilities): BoundTool;
};

/**
 * A tool bound to its module: everything a transport (MCP, REST) needs to serve it.
 * Transports know nothing about concrete tools, and tools know nothing about transports.
 */
export type BoundTool = {
  name: string;
  module: ModuleInfo;
  title: string;
  /** The only documentation the caller sees: what it does, when to call it, an example. */
  description: string;
  /** Arguments; the transport validates them with this schema before call. */
  input: Schema;
  /** Response data, including source and attribution. */
  output: Schema;
  /** The answer is a PNG: REST sends the image itself instead of the JSON data. */
  image: boolean;
  /**
   * The tool runs as a task: a call answers at once with a task_id, and the result (output) is read through task_status.
   * Transports then advertise the start shape, not output, as the answer of the call.
   */
  task: boolean;
  /** Runs the tool on arguments already validated by input. Throws MapsError on errors the caller can fix. */
  call(args: unknown): Promise<ToolResult>;
};

/** data matches output; text is the same answer for a model to read; image is a PNG. */
export type ToolResult = { data: Record<string, unknown>; text: string; image?: Uint8Array };

export type ToolConfig<In extends Schema, Out extends Schema> = {
  title: string;
  description: string;
  input: In;
  /** Without source and attribution: they are added when the tool is bound. */
  output: Out;
  /** Set when every answer carries a PNG image. */
  image?: true;
  /** Set when the calculation outlasts what proxies and MCP clients wait for: it starts as a task. */
  task?: true;
};

/** Handler: argument types come from input, data types from output. */
export type ToolRun<In extends Schema, Out extends Schema> = (args: z.output<In>) => Promise<{ data: z.input<Out>; text: string; image?: Uint8Array }>;

export type ToolBuilder = {
  /** The module that serves the tool. */
  module: ModuleInfo;
  register<In extends Schema, Out extends Schema>(config: ToolConfig<In, Out>, run: ToolRun<In, Out>): void;
};

/**
 * Declares a tool that needs the `requires` capability. build receives the module's port
 * and calls tool.register exactly once: this way source and attribution are added in one place,
 * and response data is checked against the output schema already at compile time.
 */
export function defineTool<C extends CapabilityId>(
  name: string,
  requires: C,
  build: (tool: ToolBuilder, port: Capabilities[C]) => void,
): ToolDef {
  return {
    name,
    requires,
    bind(capabilities) {
      const capability = capabilities[requires];
      if (!capability) throw new Error(`Инструмент ${name} привязывается без возможности ${requires}`);
      const { module } = capability;
      let bound: BoundTool | undefined;
      build(
        {
          module,
          register(config, run) {
            if (bound) throw new Error(`Инструмент ${name} вызвал tool.register дважды`);
            bound = bindTool(name, module, config, run);
          },
        },
        capability.port,
      );
      if (!bound) throw new Error(`Инструмент ${name} не вызвал tool.register`);
      return bound;
    },
  };
}

function bindTool<In extends Schema, Out extends Schema>(name: string, module: ModuleInfo, config: ToolConfig<In, Out>, run: ToolRun<In, Out>): BoundTool {
  return {
    name,
    module,
    title: config.title,
    description: config.description,
    input: config.input,
    output: config.output.extend(sourceFields),
    image: config.image === true,
    task: bindTask(name, config),
    async call(args) {
      // The transport has validated args against config.input, so they have its output type.
      const { data, text, image } = await run(args as z.output<In>);
      return { data: { ...data, source: module.id, attribution: module.attribution }, text, image };
    },
  };
}

/** A task's result is JSON data that task_status carries, so a PNG answer cannot be one. */
function bindTask(name: string, config: { task?: true; image?: true }): boolean {
  if (config.task && config.image) throw new Error(`Инструмент ${name} не может быть и задачей, и картинкой`);
  return config.task === true;
}

/** The text of an answer with the line every tool adds: where the data came from. */
export function withAttribution(text: string, module: ModuleInfo): string {
  return `${text}\n\nИсточник: ${module.attribution}.`;
}

const sourceFields = {
  source: z.string().describe('Модуль, который ответил, например nominatim'),
  attribution: z.string().describe('Подпись источника данных'),
};

export const pointSchema = z.object({
  lat: z.number().min(-90).max(90).describe('Широта, например 55.7539'),
  lon: z.number().min(-180).max(180).describe('Долгота, например 37.6208'),
});
