import { McpServer, type StandardSchemaWithJSON } from '@modelcontextprotocol/server';
import type { App } from './app.ts';
import { MapsError } from './domain/errors.ts';
import { STATUS_TITLE, statusDescription, statusOutput } from './tools/status.ts';
import type { BoundTool } from './tools/tool.ts';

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
  for (const tool of app.tools) registerTool(server, tool);
  return server;
}

function registerTool(server: McpServer, tool: BoundTool): void {
  // Schemas are widened to the SDK type: its callback is described by a conditional type that TypeScript does not resolve
  // for a schema it does not know statically. The SDK validates arguments against inputSchema before the callback.
  const inputSchema: StandardSchemaWithJSON = tool.input;
  const outputSchema: StandardSchemaWithJSON = tool.output;
  server.registerTool(
    tool.name,
    { title: tool.title, description: tool.description, inputSchema, outputSchema, annotations: READ_ONLY },
    async (args) => {
      try {
        const { data, text, image } = await tool.call(args);
        return {
          content: [
            { type: 'text', text: `${text}\n\nИсточник: ${tool.module.attribution}.` },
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
