import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MapsError } from '../domain/errors.ts';
import { createQuota } from './quota.ts';

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'maps-quota-'));
  file = join(dir, 'state', 'quota.json');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

// 2026-11-21 12:00 Moscow time.
const noon = Date.parse('2026-11-21T09:00:00Z');

test('списывает запросы и не пускает сверх бюджета', () => {
  const quota = createQuota({ file, module: 'yandex_static', budget: 2, now: () => noon });
  quota.take();
  quota.take();
  expect(() => quota.take()).toThrow(MapsError);
  expect(quota.status()).toEqual({ module: 'yandex_static', used: 2, budget: 2, left: 0, resetsAt: '2026-11-21T21:00:00.000Z' });
});

test('исчерпанный бюджет — quota_exhausted с временем сброса', () => {
  const quota = createQuota({ file, module: 'yandex_static', budget: 0, now: () => noon });
  try {
    quota.take();
    throw new Error('ожидалась ошибка');
  } catch (error) {
    expect(error).toBeInstanceOf(MapsError);
    expect((error as MapsError).code).toBe('quota_exhausted');
    expect((error as MapsError).hint).toContain('2026-11-21T21:00:00.000Z');
  }
});

test('новые сутки начинаются в полночь по Москве, а не по UTC', () => {
  let at = Date.parse('2026-11-21T20:59:00Z'); // 23:59 Moscow time
  const quota = createQuota({ file, module: 'm', budget: 1, now: () => at });
  quota.take();
  at = Date.parse('2026-11-21T21:01:00Z'); // 00:01 Moscow time — a new day
  expect(() => quota.take()).not.toThrow();
});

test('счётчик общий для экземпляров сервера и раздельный для модулей', () => {
  const first = createQuota({ file, module: 'a', budget: 2, now: () => noon });
  const second = createQuota({ file, module: 'a', budget: 2, now: () => noon });
  const other = createQuota({ file, module: 'b', budget: 2, now: () => noon });
  first.take();
  second.take();
  expect(() => first.take()).toThrow(MapsError);
  expect(other.status().used).toBe(0);
});

test('повреждённый файл — громкая ошибка, а не тихий сброс', () => {
  const quota = createQuota({ file: join(dir, 'quota.json'), module: 'a', budget: 5, now: () => noon });
  writeFileSync(join(dir, 'quota.json'), JSON.stringify({ a: { day: '2026-11-21', used: 'много' } }));
  expect(() => quota.take()).toThrow('повреждён');
});
