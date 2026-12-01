import { McpServer, type StandardSchemaWithJSON } from '@modelcontextprotocol/server';
import type { App } from './app.ts';
import { MapsError } from './domain/errors.ts';
import { STATUS_TITLE, statusDescription, statusOutput } from './tools/status.ts';
import { TASK_STATUS_NAME, TASK_STATUS_TITLE, taskStartedOutput, taskStatusDescription, taskStatusInput, taskStatusOutput } from './tools/task-status.ts';
import { type BoundTool, withAttribution } from './tools/tool.ts';

const INTRO = 'Карты по России: Яндекс Карты и OpenStreetMap. Координаты — объект { lat, lon }.';

/** All tools only read data; some call external services. */
const READ_ONLY = { readOnlyHint: true, openWorldHint: true } as const;

/** A new MCP server instance over the app. Instances are cheap: modules and their request queues live in the app. */
export function createMcpServer(app: App): McpServer {
  const server = new McpServer({ name: 'maps', version: app.version }, { instructions: `${INTRO} ${app.report.summary}` });
  server.registerTool(
    'maps_status',
    {
      title: STATUS_TITLE,
      description: statusDescription(app.report),
      outputSchema: statusOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const { data, text } = app.status();
      return { content: [{ type: 'text', text }], structuredContent: data };
    },
  );
  for (const tool of app.tools) registerTool(server, app, tool);
  if (app.taskTools.length > 0) registerTaskStatus(server, app);
  return server;
}

/** Without a task tool there is nothing to ask about, so the tool is not there. */
function registerTaskStatus(server: McpServer, app: App): void {
  const inputSchema: StandardSchemaWithJSON = taskStatusInput;
  const outputSchema: StandardSchemaWithJSON = taskStatusOutput(app.taskTools);
  server.registerTool(
    TASK_STATUS_NAME,
    { title: TASK_STATUS_TITLE, description: taskStatusDescription(app.taskTools), inputSchema, outputSchema, annotations: { readOnlyHint: true, openWorldHint: false } },
    async (args) => {
      try {
        const { data, text } = app.tasks.status(taskStatusInput.parse(args).task_id);
        // A failed task is a successful call: the answer is that the calculation failed, so it is not isError.
        return { content: [{ type: 'text', text }], structuredContent: data };
      } catch (error) {
        // An unknown task_id is an error the agent can fix by starting the calculation again.
        if (!(error instanceof MapsError)) throw error;
        return { content: [{ type: 'text', text: error.toText() }], isError: true };
      }
    },
  );
}

function registerTool(server: McpServer, app: App, tool: BoundTool): void {
  // Schemas are widened to the SDK type: its callback is described by a conditional type that TypeScript does not resolve
  // for a schema it does not know statically. The SDK validates arguments against inputSchema before the callback.
  const inputSchema: StandardSchemaWithJSON = tool.input;
  // A task tool answers the call with the start of the task; its own output is the result inside task_status.
  const outputSchema: StandardSchemaWithJSON = tool.task ? taskStartedOutput : tool.output;
  server.registerTool(
    tool.name,
    { title: tool.title, description: tool.description, inputSchema, outputSchema, annotations: READ_ONLY },
    async (args) => {
      try {
        if (tool.task) {
          const { data, text } = app.tasks.start(tool, args);
          return { content: [{ type: 'text', text }], structuredContent: data };
        }
        const { data, text, image } = await tool.call(args);
        return {
          content: [
            { type: 'text', text: withAttribution(text, tool.module) },
            ...(image ? [{ type: 'image' as const, data: Buffer.from(image).toString('base64'), mimeType: 'image/png' }] : []),
          ],
          structuredContent: data,
        };
      } catch (error) {
        // MapsError is an error the agent can read and fix. Anything else is a bug, which the SDK will format.
        if (!(error instanceof MapsError)) throw error;
        return { content: [{ type: 'text', text: error.toText() }], isError: true };
      }
    },
  );
}
