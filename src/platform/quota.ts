import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import * as z from 'zod/v4';
import { MapsError } from '../domain/errors.ts';

export type QuotaStatus = { module: string; used: number; budget: number; left: number; resetsAt: string };

/** Суточный бюджет запросов одного модуля. */
export type Quota = {
  /** Списывает запрос до отправки. Бюджет исчерпан — quota_exhausted, и запрос не уходит. */
  take(): void;
  status(): QuotaStatus;
};

export type QuotaOptions = { file: string; module: string; budget: number; now?: () => number };

const stateSchema = z.record(z.string(), z.object({ day: z.string(), used: z.number().int().min(0) }));
type State = z.infer<typeof stateSchema>;

// Когда Яндекс начинает новые сутки, документация не говорит; считаем по Москве (UTC+3) — допущение.
const MOSCOW_OFFSET_MS = 3 * 60 * 60 * 1_000;
const DAY_MS = 24 * 60 * 60 * 1_000;
const moscowDay = (now: number) => new Date(now + MOSCOW_OFFSET_MS).toISOString().slice(0, 10);
const nextMoscowMidnight = (now: number) => new Date(Date.parse(`${moscowDay(now)}T00:00:00Z`) - MOSCOW_OFFSET_MS + DAY_MS);

/**
 * Счётчик в файле, общем для всех экземпляров сервера: агент может держать несколько.
 * Файл перечитывается перед каждым запросом. Блокировки нет — два процесса изредка теряют отсчёт,
 * это покрывает запас бюджета ниже лимита Яндекса (DESIGN.md, раздел 6).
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
    // Не обнуляем молча: потерянный счётчик — прямой путь к блокировке ключа.
    if (!parsed.success) throw new Error(`Файл счётчиков ${file} повреждён; удалите его, только если уверены, что лимиты не превышены`);
    return parsed.data;
  }

  function write(state: State): void {
    mkdirSync(dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`);
    renameSync(temporary, file); // атомарно: читатель видит либо старый файл, либо новый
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
