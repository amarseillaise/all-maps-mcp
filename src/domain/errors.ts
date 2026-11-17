export type ErrorCode =
  | 'invalid_input' // параметры не сочетаются
  | 'auth' // ключ неверный или ещё не активирован
  | 'quota_exhausted' // суточный бюджет запросов исчерпан
  | 'provider_unavailable' // сервис не ответил или вернул ошибку
  | 'no_route' // маршрут между точками не найден
  | 'too_far'; // маршрут длиннее предела сервиса

/**
 * Ошибка, которую агент может прочитать и исправить. Всё, что не MapsError, —
 * ошибка в коде сервера, а не в запросе.
 */
export class MapsError extends Error {
  override readonly name = 'MapsError';
  readonly code: ErrorCode;
  /** Модуль, в котором случилась ошибка, например `valhalla`. */
  readonly module: string | undefined;
  /** Что сделать агенту, чтобы запрос прошёл. */
  readonly hint: string | undefined;

  constructor(code: ErrorCode, message: string, details: { module?: string; hint?: string } = {}) {
    super(message);
    this.code = code;
    this.module = details.module;
    this.hint = details.hint;
  }

  /** Например: `[provider_unavailable] valhalla: сервис не ответил за 10 с. Повторите позже.` */
  toText(): string {
    const where = this.module ? `${this.module}: ` : '';
    return [`[${this.code}] ${where}${this.message}`, this.hint].filter(Boolean).join(' ');
  }
}
