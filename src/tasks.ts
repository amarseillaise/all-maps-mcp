import { type ErrorJson, internalError, MapsError } from './domain/errors.ts';
import { type BoundTool, type ToolResult, withAttribution } from './tools/tool.ts';

/** How long a finished task can still be asked about. A working task never expires: someone is waiting for it. */
export const TASK_TTL_MS = 60 * 60 * 1000;

export type TaskStore = {
  /** Starts the tool on arguments already validated and answers at once; the tool runs on its own. */
  start(tool: BoundTool, args: unknown): ToolResult;
  /** Throws MapsError not_found for an unknown or expired id. A failed task is an answer, not an error. */
  status(taskId: string): ToolResult;
};

type Entry =
  | { tool: BoundTool; status: 'working' }
  | { tool: BoundTool; status: 'completed'; finishedAt: number; result: ToolResult }
  | { tool: BoundTool; status: 'failed'; finishedAt: number; error: ErrorJson; text: string };

/** A MapsError keeps everything the caller can act on; anything else is a bug and shows only the generic message. */
function describeFailure(error: unknown): { error: ErrorJson; text: string } {
  if (error instanceof MapsError) return { error: error.toJson(), text: error.toText() };
  const internal = internalError(error);
  return { error: internal, text: `[${internal.code}] ${internal.message}` };
}

/**
 * Tasks live in process memory and are lost on restart: the calculation is deterministic and can be started again.
 * The clock is a parameter so tests do not wait an hour.
 */
export function createTaskStore(options: { now?: () => number } = {}): TaskStore {
  const now = options.now ?? Date.now;
  const entries = new Map<string, Entry>();

  // Expiry happens on access, not on a timer. It sweeps every task, not just the one asked about:
  // a task nobody asks about again would otherwise stay in memory forever.
  function sweep(): void {
    for (const [id, entry] of entries) {
      if (entry.status !== 'working' && now() - entry.finishedAt >= TASK_TTL_MS) entries.delete(id);
    }
  }

  async function run(id: string, tool: BoundTool, args: unknown): Promise<void> {
    try {
      const result = await tool.call(args);
      entries.set(id, { tool, status: 'completed', finishedAt: now(), result });
    } catch (error) {
      // Nobody awaits this promise, so nothing may escape from here: an unhandled rejection would crash the server.
      entries.set(id, { tool, status: 'failed', finishedAt: now(), ...describeFailure(error) });
    }
  }

  return {
    start(tool, args) {
      sweep();
      const id = crypto.randomUUID();
      entries.set(id, { tool, status: 'working' });
      void run(id, tool, args);
      return {
        data: { task_id: id, status: 'working' },
        text: `Расчёт запущен, task_id: ${id}. Вызовите task_status с этим task_id через несколько секунд.`,
      };
    },
    status(taskId) {
      sweep();
      const entry = entries.get(taskId);
      if (!entry) {
        throw new MapsError('not_found', `Расчёт ${taskId} не найден: такого task_id нет или он завершился больше часа назад.`, {
          hint: 'Расчёт детерминирован: запустите его заново и спрашивайте новый task_id.',
        });
      }
      const base = { task_id: taskId, status: entry.status };
      switch (entry.status) {
        case 'working':
          return { data: base, text: 'Расчёт ещё идёт. Спросите снова через несколько секунд.' };
        case 'completed':
          return { data: { ...base, result: entry.result.data }, text: withAttribution(entry.result.text, entry.tool.module) };
        case 'failed':
          return { data: { ...base, error: entry.error }, text: entry.text };
      }
    },
  };
}
