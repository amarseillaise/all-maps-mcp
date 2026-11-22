import { expect, test } from 'bun:test';
import * as z from 'zod/v4';
import { defineTool } from '../src/tools/tool.ts';

// Compile-time check: bun run typecheck fails if an @ts-expect-error did not fire.
// The tool code itself is not run; only type inference is needed.
const typed = defineTool('typed', 'links', (tool) => {
  const input = z.object({ q: z.string(), limit: z.number().default(3) });
  const output = z.object({ count: z.number() });

  tool.register({ title: 't', description: 'd', input, output }, async ({ q, limit }) => ({ data: { count: q.length + limit }, text: '' }));

  // @ts-expect-error — data does not match the output schema: a string instead of a number
  tool.register({ title: 't', description: 'd', input, output }, async () => ({ data: { count: 'много' }, text: '' }));

  // @ts-expect-error — no such argument in the input schema
  tool.register({ title: 't', description: 'd', input, output }, async ({ missing }) => ({ data: { count: missing }, text: '' }));
});

test('данные инструмента сверяются со схемами ещё при компиляции', () => {
  expect(typed.name).toBe('typed');
});
