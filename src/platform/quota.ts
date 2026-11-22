import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import * as z from 'zod/v4';
import { MapsError } from '../domain/errors.ts';

export type QuotaStatus = { module: string; used: number; budget: number; left: number; resetsAt: string };

/** Daily request budget of one module. */
export type Quota = {
  /** Charges the request before sending it. If the budget is used up, quota_exhausted is raised and the request is not sent. */
  take(): void;
  status(): QuotaStatus;
};

export type QuotaOptions = { file: string; module: string; budget: number; now?: () => number };

const stateSchema = z.record(z.string(), z.object({ day: z.string(), used: z.number().int().min(0) }));
type State = z.infer<typeof stateSchema>;

// The docs do not say when Yandex starts a new day; we count by Moscow time (UTC+3), an assumption.
const MOSCOW_OFFSET_MS = 3 * 60 * 60 * 1_000;
const DAY_MS = 24 * 60 * 60 * 1_000;
const moscowDay = (now: number) => new Date(now + MOSCOW_OFFSET_MS).toISOString().slice(0, 10);
const nextMoscowMidnight = (now: number) => new Date(Date.parse(`${moscowDay(now)}T00:00:00Z`) - MOSCOW_OFFSET_MS + DAY_MS);

/**
 * The counter lives in a file shared by all server instances: an agent may run several.
 * The file is re-read before each request. There is no lock, so two processes may occasionally lose a count,
 * the budget margin below the Yandex limit covers this.
 */
export function createQuota({ file, module, budget, now = Date.now }: QuotaOptions): Quota {
  function read(): State {
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
      throw error;
    }
    const parsed = stateSchema.safeParse(JSON.parse(text));
    // Do not reset silently: a lost counter leads straight to the key being blocked.
    if (!parsed.success) throw new Error(`Файл счётчиков ${file} повреждён; удалите его, только если уверены, что лимиты не превышены`);
    return parsed.data;
  }

  function write(state: State): void {
    mkdirSync(dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`);
    renameSync(temporary, file); // atomic: a reader sees either the old file or the new one
  }

  function usedToday(state: State, at: number): number {
    const entry = state[module];
    return entry?.day === moscowDay(at) ? entry.used : 0;
  }

  return {
    take() {
      const at = now();
      const state = read();
      const used = usedToday(state, at);
      if (used >= budget) {
        const resetsAt = nextMoscowMidnight(at);
        throw new MapsError('quota_exhausted', `суточный бюджет ${budget} запросов исчерпан.`, {
          module,
          hint: `Счётчик сбросится ${resetsAt.toISOString()} (полночь по Москве). Ключ блокируют за превышение лимита — не обходите бюджет.`,
        });
      }
      write({ ...state, [module]: { day: moscowDay(at), used: used + 1 } });
    },

    status() {
      const at = now();
      const used = usedToday(read(), at);
      return { module, used, budget, left: Math.max(budget - used, 0), resetsAt: nextMoscowMidnight(at).toISOString() };
    },
  };
}
