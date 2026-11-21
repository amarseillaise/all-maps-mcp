import { expect, test } from 'bun:test';
import * as z from 'zod/v4';
import { defineTool } from '../src/tools/tool.ts';

// Проверка на этапе компиляции: bun run typecheck падает, если @ts-expect-error не сработал.
// Сам код инструмента не выполняется — нужен только вывод типов.
const typed = defineTool('typed', 'links', (tool) => {
  const input = z.object({ q: z.string(), limit: z.number().default(3) });
  const output = z.object({ count: z.number() });

  tool.register({ title: 't', description: 'd', input, output }, async ({ q, limit }) => ({ data: { count: q.length + limit }, text: '' }));

  // @ts-expect-error — данные не по выходной схеме: строка вместо числа
  tool.register({ title: 't', description: 'd', input, output }, async () => ({ data: { count: 'много' }, text: '' }));

  // @ts-expect-error — аргумента нет во входной схеме
  tool.register({ title: 't', description: 'd', input, output }, async ({ missing }) => ({ data: { count: missing }, text: '' }));
});

test('данные инструмента сверяются со схемами ещё при компиляции', () => {
  expect(typed.name).toBe('typed');
});
