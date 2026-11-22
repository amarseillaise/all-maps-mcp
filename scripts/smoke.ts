/**
 * Checks the whole server against live services: starts it over stdio, like an MCP client,
 * and runs the scenario "address → nearby places → route → matrix → link → picture".
 * Run by hand: `bun run smoke [router] [geocoder]`; the defaults are valhalla and nominatim.
 * Tool steps that cannot run (no Yandex key) are skipped and marked.
 * Yandex requests are charged to the real budget (~/.maps-mcp/quota.json).
 * A non-zero exit code means a step returned an unexpected error.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const [router = 'valhalla', geocoder = 'nominatim'] = process.argv.slice(2);
const root = join(import.meta.dir, '..');
const envFile = join(root, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile); // Yandex keys come from the server's .env

const transport = new StdioClientTransport({
  command: 'bun',
  args: ['--no-env-file', join(root, 'src', 'index.ts')],
  env: { ...process.env, MAPS_MCP_GEOCODER: geocoder, MAPS_MCP_ROUTER: router } as Record<string, string>,
});
const client = new Client({ name: 'maps-smoke', version: '1' }, { versionNegotiation: { mode: 'auto' } });
await client.connect(transport);
const available = new Set((await client.listTools()).tools.map((tool) => tool.name));
console.log(`маршрутизатор ${router}, геокодер ${geocoder}; инструменты: ${[...available].join(', ')}\n`);

type Point = { lat: number; lon: number };
let failures = 0;
async function step(name: string, args: Record<string, unknown>, expectError = false) {
  if (!available.has(name)) {
    console.log(`skip ${name}: инструмента нет — смотрите maps_status`);
    return undefined;
  }
  const started = Date.now();
  const result = await client.callTool({ name, arguments: args });
  const blocks = result.content as { type: string; text?: string; data?: string }[];
  const image = blocks.find((block) => block.type === 'image');
  const ok = Boolean(result.isError) === expectError;
  if (!ok) failures++;
  const first = blocks[0]?.text?.split('\n')[0] ?? '';
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} (${Date.now() - started} мс): ${first}${image ? ` [картинка ${Math.round(((image.data?.length ?? 0) * 3) / 4 / 1024)} КБ]` : ''}`);
  return result.structuredContent as Record<string, unknown> | undefined;
}

const geo = await step('geocode', { query: 'Москва, Тверская улица 7', limit: 1 });
const start = (geo?.results as { point: Point }[] | undefined)?.[0]?.point ?? { lat: 55.7583, lon: 37.6116 };
const vdnh = { lat: 55.8263, lon: 37.6377 };
await step('reverse_geocode', { point: start, kind: 'street' });
await step('search_places', { near: start, category: 'pharmacy', radius_m: 500, limit: 3 });

// Agent path: "hint → full address → coordinates".
const hints = await step('suggest', { text: 'вкусвилл тверская', near: start, radius_m: 3_000, types: ['biz'], limit: 3 });
const address = (hints?.results as { address: string | null }[] | undefined)?.[0]?.address;
if (address) await step('geocode', { query: address, limit: 1 });

const walk = await step('route', { points: [start, vdnh], mode: 'walk', steps: true, geometry: true });
await step('distance_matrix', { origins: [start], destinations: [vdnh], mode: 'car' });
await step('route', { points: [start, { lat: 58.45, lon: 38.35 }], mode: 'car' }, true); // middle of a reservoir: expect no_route
await step('maps_link', { action: 'route', points: [start, vdnh], mode: 'transit' });
await step('static_map', {
  markers: [{ point: start, label: 1 }, { point: vdnh, label: 2, color: 'blue' }],
  path: (walk?.path as Point[] | undefined) ?? [start, vdnh],
  width: 450,
  height: 300,
});
await step('maps_status', {});

await client.close();
console.log(failures ? `\nНе прошло шагов: ${failures}` : '\nВсе шаги прошли.');
process.exit(failures ? 1 : 0);
