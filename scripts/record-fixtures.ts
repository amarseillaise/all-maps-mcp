/**
 * Записывает ответы живых сервисов в test/fixtures — тесты провайдеров работают по ним без сети.
 * Запускать вручную: `bun run fixtures`. Запросы идут по одному с паузой в секунду:
 * так требуют правила Nominatim и FOSSGIS.
 */
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import pkg from '../package.json' with { type: 'json' };

const USER_AGENT = `maps-mcp/${pkg.version} (fixture recorder)`;
const ROOT = join(import.meta.dir, '..', 'test', 'fixtures');

const NOMINATIM = 'https://nominatim.openstreetmap.org';
const VALHALLA = 'https://valhalla1.openstreetmap.de';
const OSRM = 'https://routing.openstreetmap.de';

// Опорные точки в Москве.
const RED_SQUARE = { lat: 55.7539, lon: 37.6208 };
const VDNH = { lat: 55.8263, lon: 37.6377 };
const GORKY_PARK = { lat: 55.7298, lon: 37.601 };
const VLADIVOSTOK = { lat: 43.1155, lon: 131.8855 };
const BARENTS_SEA = { lat: 72.0, lon: 40.0 };
const RYBINSK_RESERVOIR = { lat: 58.45, lon: 38.35 };
const SAINT_PETERSBURG = { lat: 59.9386, lon: 30.3141 };
const GOGLAND = { lat: 60.0464, lon: 26.9719 }; // остров с дорогами, но без моста: автомобилем не доехать // середина водохранилища: до дорог больше километра

// Привязка точки к дороге: не дальше 1 км (DESIGN.md, 4.5). Valhalla: radius — мягкий, search_cutoff — жёсткий предел.
const SNAP_M = 1_000;
const valhallaPoint = (p: { lat: number; lon: number }) => ({ ...p, radius: 200, search_cutoff: SNAP_M });
const osrmRadiuses = (count: number) => Array(count).fill(SNAP_M).join(';');

/**
 * key — имя переменной с ключом Яндекса: ключ подставляется в параметр apikey только в момент запроса,
 * в файл запрос сохраняется без него. 'invalid' — заведомо неверный ключ, для записи ответа об ошибке.
 * binary — ответ картинкой: сохраняется рядом файлом .png.
 */
type Fixture = { name: string; url: string; body?: unknown; key?: string; invalidKey?: boolean; binary?: boolean };

// Ключи Яндекса нужны только для его записей; для OSM .env не обязателен.
const envFile = join(import.meta.dir, '..', '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);
const YANDEX_GEOCODER = 'https://geocode-maps.yandex.ru/v1/';
const YANDEX_SUGGEST = 'https://suggest-maps.yandex.ru/v1/suggest';
const YANDEX_STATIC = 'https://static-maps.yandex.ru/v1';
const KAZAN = { lat: 55.7963, lon: 49.1088 };
const TVERSKAYA_7 = { lat: 55.7583, lon: 37.6116 };

const q = (params: Record<string, string | number>) =>
  new URLSearchParams(Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)]))).toString();
const ll = (...points: { lat: number; lon: number }[]) => points.map((p) => `${p.lon},${p.lat}`).join(';');
const nearRedSquare = (radiusDeg: number) =>
  `${RED_SQUARE.lon - radiusDeg * 1.78},${RED_SQUARE.lat + radiusDeg},${RED_SQUARE.lon + radiusDeg * 1.78},${RED_SQUARE.lat - radiusDeg}`;

const FIXTURES: Fixture[] = [
  // Nominatim: геокодер
  { name: 'nominatim/search-address', url: `${NOMINATIM}/search?${q({ q: 'Москва, Тверская 7', format: 'jsonv2', addressdetails: 1, limit: 3, 'accept-language': 'ru' })}` },
  { name: 'nominatim/search-nothing', url: `${NOMINATIM}/search?${q({ q: 'zzzqqq несуществующий адрес 999', format: 'jsonv2', addressdetails: 1, limit: 3, 'accept-language': 'ru' })}` },
  { name: 'nominatim/reverse-house', url: `${NOMINATIM}/reverse?${q({ lat: 55.7585, lon: 37.6117, zoom: 18, format: 'jsonv2', addressdetails: 1, 'accept-language': 'ru' })}` },
  { name: 'nominatim/reverse-locality', url: `${NOMINATIM}/reverse?${q({ lat: 55.7585, lon: 37.6117, zoom: 10, format: 'jsonv2', addressdetails: 1, 'accept-language': 'ru' })}` },
  { name: 'nominatim/reverse-sea', url: `${NOMINATIM}/reverse?${q({ lat: BARENTS_SEA.lat, lon: BARENTS_SEA.lon, zoom: 18, format: 'jsonv2', addressdetails: 1, 'accept-language': 'ru' })}` },
  // Nominatim: места (около 700 м и 5 км вокруг Красной площади)
  { name: 'nominatim/places-pharmacy', url: `${NOMINATIM}/search?${q({ q: 'pharmacy', format: 'jsonv2', addressdetails: 1, extratags: 1, limit: 40, bounded: 1, viewbox: nearRedSquare(0.0063), 'accept-language': 'ru' })}` },
  { name: 'nominatim/places-cafe-wide', url: `${NOMINATIM}/search?${q({ q: 'cafe', format: 'jsonv2', addressdetails: 1, extratags: 1, limit: 40, bounded: 1, viewbox: nearRedSquare(0.045), 'accept-language': 'ru' })}` },
  { name: 'nominatim/places-atm', url: `${NOMINATIM}/search?${q({ q: 'atm', format: 'jsonv2', addressdetails: 1, extratags: 1, limit: 40, bounded: 1, viewbox: nearRedSquare(0.03), 'accept-language': 'ru' })}` },

  // Valhalla
  {
    name: 'valhalla/route-car-steps',
    url: `${VALHALLA}/route`,
    body: { locations: [RED_SQUARE, VDNH].map(valhallaPoint), costing: 'auto', units: 'kilometers', directions_options: { language: 'ru-RU' } },
  },
  {
    name: 'valhalla/route-walk-3-points',
    url: `${VALHALLA}/route`,
    body: { locations: [RED_SQUARE, GORKY_PARK, VDNH].map(valhallaPoint), costing: 'pedestrian', units: 'kilometers', directions_type: 'none' },
  },
  {
    name: 'valhalla/matrix-car',
    url: `${VALHALLA}/sources_to_targets`,
    body: { sources: [RED_SQUARE, GORKY_PARK].map(valhallaPoint), targets: [VDNH, GORKY_PARK].map(valhallaPoint), costing: 'auto', units: 'kilometers' },
  },
  { name: 'valhalla/error-too-far', url: `${VALHALLA}/route`, body: { locations: [RED_SQUARE, VLADIVOSTOK].map(valhallaPoint), costing: 'auto' } },
  { name: 'valhalla/error-no-path', url: `${VALHALLA}/route`, body: { locations: [RED_SQUARE, VDNH], costing: 'bicycle' } },
  { name: 'valhalla/error-far-from-roads', url: `${VALHALLA}/route`, body: { locations: [RED_SQUARE, RYBINSK_RESERVOIR].map(valhallaPoint), costing: 'auto' } },

  // OSRM (FOSSGIS: отдельный сервер на каждый профиль)
  { name: 'osrm/route-car-steps', url: `${OSRM}/routed-car/route/v1/driving/${ll(RED_SQUARE, VDNH)}?${q({ overview: 'full', geometries: 'geojson', steps: 'true', radiuses: osrmRadiuses(2) })}` },
  { name: 'osrm/route-foot-3-points', url: `${OSRM}/routed-foot/route/v1/driving/${ll(RED_SQUARE, GORKY_PARK, VDNH)}?${q({ overview: 'full', geometries: 'geojson', steps: 'false', radiuses: osrmRadiuses(3) })}` },
  { name: 'osrm/table-car', url: `${OSRM}/routed-car/table/v1/driving/${ll(RED_SQUARE, GORKY_PARK, VDNH, GORKY_PARK)}?${q({ sources: '0;1', destinations: '2;3', annotations: 'distance,duration', radiuses: osrmRadiuses(4) })}` },
  { name: 'osrm/error-no-route', url: `${OSRM}/routed-car/route/v1/driving/${ll(SAINT_PETERSBURG, GOGLAND)}?${q({ overview: 'false', radiuses: osrmRadiuses(2) })}` },
  // Яндекс Геокодер
  { name: 'yandex/geocode-address', key: 'YANDEX_GEOCODER_API_KEY', url: `${YANDEX_GEOCODER}?${q({ geocode: 'Москва, Тверская улица, 7', format: 'json', lang: 'ru_RU', results: 3 })}` },
  { name: 'yandex/geocode-strict-area', key: 'YANDEX_GEOCODER_API_KEY', url: `${YANDEX_GEOCODER}?${q({ geocode: 'улица Баумана 1', format: 'json', lang: 'ru_RU', results: 3, bbox: `${KAZAN.lon - 0.3},${KAZAN.lat - 0.2}~${KAZAN.lon + 0.3},${KAZAN.lat + 0.2}`, rspn: 1 })}` },
  { name: 'yandex/geocode-nothing', key: 'YANDEX_GEOCODER_API_KEY', url: `${YANDEX_GEOCODER}?${q({ geocode: 'zzzqqq несуществующий адрес 999', format: 'json', lang: 'ru_RU', results: 3 })}` },
  { name: 'yandex/reverse-house', key: 'YANDEX_GEOCODER_API_KEY', url: `${YANDEX_GEOCODER}?${q({ geocode: `${TVERSKAYA_7.lon},${TVERSKAYA_7.lat}`, kind: 'house', format: 'json', lang: 'ru_RU', results: 1 })}` },
  { name: 'yandex/reverse-metro', key: 'YANDEX_GEOCODER_API_KEY', url: `${YANDEX_GEOCODER}?${q({ geocode: `${TVERSKAYA_7.lon},${TVERSKAYA_7.lat}`, kind: 'metro', format: 'json', lang: 'ru_RU', results: 2 })}` },
  { name: 'yandex/geocode-invalid-key', invalidKey: true, url: `${YANDEX_GEOCODER}?${q({ geocode: 'Москва', format: 'json' })}` },
  // Яндекс Геосаджест
  { name: 'yandex/suggest-organization', key: 'YANDEX_SUGGEST_API_KEY', url: `${YANDEX_SUGGEST}?${q({ text: 'вкусвилл тверская', lang: 'ru', results: 5, print_address: 1, ll: `${TVERSKAYA_7.lon},${TVERSKAYA_7.lat}`, spn: '0.1,0.06' })}` },
  { name: 'yandex/suggest-nothing', key: 'YANDEX_SUGGEST_API_KEY', url: `${YANDEX_SUGGEST}?${q({ text: 'zzzqqqwww', lang: 'ru', results: 5, print_address: 1 })}` },
  // Яндекс Static API
  {
    name: 'yandex/static-markers-path',
    key: 'YANDEX_STATIC_API_KEY',
    binary: true,
    url: `${YANDEX_STATIC}?${q({ lang: 'ru_RU', size: '450,300', theme: 'light', pt: `${RED_SQUARE.lon},${RED_SQUARE.lat},pm2rdm1~${VDNH.lon},${VDNH.lat},pm2blm2`, pl: `c:1E6FD9E0,w:5,${RED_SQUARE.lon},${RED_SQUARE.lat},${GORKY_PARK.lon},${GORKY_PARK.lat},${VDNH.lon},${VDNH.lat}` })}`,
  },
  { name: 'yandex/static-bad-request', key: 'YANDEX_STATIC_API_KEY', binary: true, url: `${YANDEX_STATIC}?${q({ lang: 'ru_RU', size: '9999,9999', ll: `${RED_SQUARE.lon},${RED_SQUARE.lat}`, z: 12 })}` },
  { name: 'yandex/static-invalid-key', invalidKey: true, binary: true, url: `${YANDEX_STATIC}?${q({ ll: `${RED_SQUARE.lon},${RED_SQUARE.lat}`, z: 12, size: '100,100' })}` },

  { name: 'osrm/error-far-from-roads', url: `${OSRM}/routed-car/route/v1/driving/${ll(RED_SQUARE, RYBINSK_RESERVOIR)}?${q({ overview: 'false', radiuses: osrmRadiuses(2) })}` },
];

const only = process.argv[2];
let last = 0;
for (const fixture of FIXTURES.filter((f) => !only || f.name.startsWith(only))) {
  const wait = last + 1_100 - Date.now();
  if (wait > 0) await Bun.sleep(wait);
  last = Date.now();

  const method = fixture.body === undefined ? 'GET' : 'POST';
  const secret = fixture.invalidKey ? '00000000-0000-0000-0000-000000000000' : fixture.key ? process.env[fixture.key] : undefined;
  if (fixture.key && !secret) throw new Error(`${fixture.name}: не задан ${fixture.key}`);
  const target = new URL(fixture.url);
  if (secret) target.searchParams.set('apikey', secret);
  const response = await fetch(target, {
    method,
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...(fixture.body ? { 'Content-Type': 'application/json' } : {}) },
    body: fixture.body === undefined ? undefined : JSON.stringify(fixture.body),
  });
  const file = join(ROOT, `${fixture.name}.json`);
  await mkdir(dirname(file), { recursive: true });
  const contentType = response.headers.get('content-type') ?? '';
  let body: unknown;
  if (fixture.binary && contentType.startsWith('image/')) {
    await Bun.write(file.replace(/\.json$/, '.png'), await response.arrayBuffer());
    body = { file: `${fixture.name.split('/').at(-1)}.png` };
  } else {
    // Ключ не должен попасть в файл, даже если сервис вернёт его в тексте ошибки.
    const text = secret ? (await response.text()).replaceAll(secret, '***') : await response.text();
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  const record = { request: { method, url: fixture.url, body: fixture.body }, recordedAt: new Date().toISOString(), status: response.status, contentType, body };
  await Bun.write(file, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`${response.status} ${fixture.name}`);
}
