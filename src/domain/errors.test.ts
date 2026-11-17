import { expect, test } from 'bun:test';
import { MapsError } from './errors.ts';

test('текст ошибки: код, модуль, что случилось и что делать', () => {
  const error = new MapsError('provider_unavailable', 'сервис не ответил за 10 с.', { module: 'valhalla', hint: 'Повторите позже.' });
  expect(error.toText()).toBe('[provider_unavailable] valhalla: сервис не ответил за 10 с. Повторите позже.');
});

test('без модуля и подсказки текст короче', () => {
  expect(new MapsError('invalid_input', 'Нужна категория или название.').toText()).toBe('[invalid_input] Нужна категория или название.');
});
