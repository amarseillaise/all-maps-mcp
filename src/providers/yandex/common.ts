import * as z from 'zod/v4';
import type { ModuleContext } from '../../modules.ts';
import type { ErrorMapper } from '../../platform/http.ts';

export const YANDEX_ATTRIBUTION = 'Данные Яндекс Карт';

/**
 * Суточный бюджет из настройки. Мусор в значении — ошибка запуска, как опечатка в имени модуля:
 * молча взятое значение по умолчанию может привести к блокировке ключа.
 */
export function budgetFrom(setting: ModuleContext['setting'], name: string, defaultBudget: number): number {
  const raw = setting(name);
  if (raw === undefined) return defaultBudget;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) throw new Error(`${name}=${raw}: нужно целое число запросов в сутки больше нуля`);
  return value;
}

const errorBody = z.object({ message: z.string() });

/** Ошибки HTTP API Яндекса: { statusCode, error, message } у геокодера и подсказок, текст у Static API. */
export const yandexError: ErrorMapper = (status, body) => {
  const message = errorBody.safeParse(body).data?.message ?? (typeof body === 'string' ? body.trim() : '');
  if (status === 403) {
    return {
      code: 'auth',
      message: `ключ отклонён${message ? `: ${message}` : ''}.`,
      hint: 'Новый ключ активируется до 15 минут после создания; если прошло больше — проверьте ключ в .env.',
    };
  }
  if (status === 400) return { code: 'invalid_input', message: `Яндекс отклонил запрос${message ? `: ${message}` : ''}.` };
  return undefined; // 429 и 5xx — стандартный разбор
};
