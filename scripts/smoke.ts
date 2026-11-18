/**
 * Проверка всего сервера на живых сервисах: запускает его по stdio, как MCP-клиент,
 * и проходит сценарий «адрес → места рядом → маршрут → матрица → ссылка».
 * Запуск вручную: `bun run smoke` (маршрутизатор valhalla) или `bun run smoke osrm`.
 * Ненулевой код выхода — какой-то шаг вернул неожиданную ошибку.
 */
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const router = process.argv[2] ?? 'valhalla';
const transport = new StdioClientTransport({
  command: 'bun',
  args: ['--no-env-file', join(import.meta.dir, '..', 'src', 'index.ts')],
  env: { ...process.env, MAPS_MCP_GEOCODER: 'nominatim', MAPS_MCP_ROUTER: router } as Record<string, string>,
});
const client = new Client({ name: 'maps-smoke', version: '1' }, { versionNegotiation: { mode: 'auto' } });
await client.connect(transport);

let failures = 0;
async function step(name: string, args: Record<string, unknown>, expectError = false) {
  const started = Date.now();
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as { text: string }[])[0]?.text ?? '';
  const ok = Boolean(result.isError) === expectError;
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} (${Date.now() - started} мс): ${text.split('\n')[0]}`);
  return result.structuredContent as Record<string, unknown> | undefined;
}

const geo = await step('geocode', { query: 'Москва, Тверская улица 7', limit: 1 });
const start = (geo?.results as { point: { lat: number; lon: number } }[] | undefined)?.[0]?.point ?? { lat: 55.7583, lon: 37.6116 };
const vdnh = { lat: 55.8263, lon: 37.6377 };
await step('reverse_geocode', { point: start, kind: 'street' });
await step('search_places', { near: start, category: 'pharmacy', radius_m: 500, limit: 3 });
await step('route', { points: [start, vdnh], mode: 'walk', steps: true, geometry: true });
await step('distance_matrix', { origins: [start], destinations: [vdnh], mode: 'car' });
await step('route', { points: [start, { lat: 58.45, lon: 38.35 }], mode: 'car' }, true); // середина водохранилища: ждём no_route
await step('maps_link', { action: 'route', points: [start, vdnh], mode: 'transit' });

await client.close();
console.log(failures ? `\nНе прошло шагов: ${failures}` : '\nВсе шаги прошли.');
process.exit(failures ? 1 : 0);
