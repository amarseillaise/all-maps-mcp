import * as z from 'zod/v4';
import type { ModuleContext } from '../../modules.ts';
import type { ErrorMapper } from '../../platform/http.ts';

export const YANDEX_ATTRIBUTION = 'Данные Яндекс Карт';

/**
 * The daily budget from the setting. Garbage in the value is a startup error, like a typo in a module name:
 * a silently used default could lead to the key being blocked.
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
 * Yandex error text. The formats differ (checked against the live service): JSON { message } from the geocoder,
 * XML <error><message>…</message></error> from Static API on 400, plain text from Static API on 403.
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
      hint: 'Новый ключ начинает работать примерно через час после создания; если прошло больше — проверьте ключ в .env.',
    };
  }
  if (status === 400) return { code: 'invalid_input', message: `Яндекс отклонил запрос${message ? `: ${message}` : ''}.` };
  return undefined; // 429 and 5xx: standard parsing
};
