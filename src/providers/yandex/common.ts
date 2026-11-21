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

/**
 * Текст ошибки Яндекса. Форматы разные (проверено вживую): JSON { message } у геокодера,
 * XML <error><message>…</message></error> у Static API на 400, голый текст у Static API на 403.
 */
function messageOf(body: unknown): string {
  const json = errorBody.safeParse(body);
  if (json.success) return json.data.message;
  if (typeof body !== 'string') return '';
  const xml = /<message>([\s\S]*?)<\/message>/.exec(body)?.[1];
  return (xml ?? body).replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&').trim();
}

export const yandexError: ErrorMapper = (status, body) => {
  const message = messageOf(body);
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
