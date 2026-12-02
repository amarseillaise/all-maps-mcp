import { describe, expect, test } from 'bun:test';
import * as z from 'zod/v4';
import { MapsError } from '../src/domain/errors.ts';
import type { Links } from '../src/domain/links.ts';
import { defineModule } from '../src/modules.ts';
import { defineTool } from '../src/tools/tool.ts';
import { connect, testApp, textOf } from './helpers.ts';

/** A reference port that names its own module, so you can see who answered. */
function links(id: string, options: { key?: string } = {}) {
  const port = (): Links => ({
    maxRoutePoints: 20,
    point: () => `https://${id}.test/point`,
    search: () => {
      throw new MapsError('provider_unavailable', 'сервис не ответил.', { module: id, hint: 'Повторите позже.' });
    },
    route: () => '',
  });
  return defineModule({
    id,
    attribution: `Данные ${id}`,
    provides: ['links'],
    init: (context) => {
      if (options.key && !context.setting(options.key)) return { disabled: `не задан ${options.key}` };
      return { links: port() };
    },
  });
}

const linkTool = defineTool('make_link', 'links', (tool, port) => {
  tool.register(
    { title: 'Ссылка', description: 'Ссылка на точку', input: z.object({ fail: z.boolean().default(false) }), output: z.object({ url: z.string() }) },
    async ({ fail }) => {
      const url = fail ? port.search({ text: 'x', traffic: false }) : port.point({ point: { lat: 0, lon: 0 }, zoom: 1, traffic: false });
      return { data: { url }, text: url };
    },
  );
});

describe('связывание модулей', () => {
  test('единственный модуль возможности подключается без настройки; ответ подписан модулем', async () => {
    const client = await connect(testApp({ modules: [links('alpha')], tools: [linkTool] }));
    const result = await client.callTool({ name: 'make_link', arguments: {} });
    expect(result.structuredContent).toEqual({ url: 'https://alpha.test/point', source: 'alpha', attribution: 'Данные alpha' });
    expect(textOf(result)).toContain('Источник: Данные alpha.');
  });

  test('модуль выключен в MAPS_MCP_DISABLE: инструмент пропал, агент узнаёт об этом из описания maps_status', async () => {
    const app = testApp({ modules: [links('alpha')], tools: [linkTool], env: { MAPS_MCP_DISABLE: 'alpha' } });
    const client = await connect(app);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(['maps_status']);
    expect(tools[0]?.description).toContain('alpha (выключен в MAPS_MCP_DISABLE)');
    expect(tools[0]?.description).toContain('make_link — модуль alpha выключен');
    expect(client.getInstructions()).toContain(app.report.summary);
  });

  test('модуль сам выключился без ключа и объясняет почему', () => {
    const { report } = testApp({ modules: [links('alpha', { key: 'ALPHA_KEY' })], tools: [linkTool] });
    expect(report.modules).toEqual([{ id: 'alpha', enabled: false, reason: 'не задан ALPHA_KEY' }]);
    expect(report.tools).toEqual([{ name: 'make_link', available: false, reason: 'модуль alpha выключен' }]);
  });

  test('пустая строка в настройке — то же, что её отсутствие', () => {
    const { report } = testApp({ modules: [links('alpha', { key: 'ALPHA_KEY' })], tools: [linkTool], env: { ALPHA_KEY: '  ' } });
    expect(report.modules[0]?.enabled).toBe(false);
  });

  test('несколько модулей и нет настройки — возможности нет, отчёт говорит, что задать', () => {
    const { report } = testApp({ modules: [links('alpha'), links('beta')], tools: [linkTool] });
    expect(report.tools).toEqual([{ name: 'make_link', available: false, reason: 'не задан MAPS_MCP_LINKS (alpha или beta)' }]);
  });

  test('несколько модулей — работает выбранный настройкой', async () => {
    const app = testApp({ modules: [links('alpha'), links('beta')], tools: [linkTool], env: { MAPS_MCP_LINKS: 'beta' } });
    const result = await (await connect(app)).callTool({ name: 'make_link', arguments: {} });
    expect((result.structuredContent as { source: string }).source).toBe('beta');
  });

  test('выбранный модуль выключен — подмены другим модулем нет', () => {
    const { report } = testApp({
      modules: [links('alpha'), links('beta')],
      tools: [linkTool],
      env: { MAPS_MCP_LINKS: 'beta', MAPS_MCP_DISABLE: 'beta' },
    });
    expect(report.tools).toEqual([{ name: 'make_link', available: false, reason: 'модуль beta выключен' }]);
  });

  test('опечатки в настройках не дают серверу стартовать', () => {
    expect(() => testApp({ modules: [links('alpha')], tools: [], env: { MAPS_MCP_DISABLE: 'alfa' } })).toThrow('нет модулей alfa');
    expect(() => testApp({ modules: [links('alpha')], tools: [linkTool], env: { MAPS_MCP_LINKS: 'alfa' } })).toThrow(
      'MAPS_MCP_LINKS=alfa: такого модуля нет',
    );
  });

  test('всё включено — короткая сводка', () => {
    expect(testApp({ modules: [links('alpha')], tools: [linkTool] }).report.summary).toBe('Все модули включены, все инструменты доступны.');
  });
});

describe('ответ инструмента', () => {
  test('картинка уходит агенту отдельным блоком image/png', async () => {
    const pictureTool = defineTool('picture', 'links', (tool) => {
      tool.register({ title: 'Картинка', description: 'Картинка', input: z.object({}), output: z.object({}) }, async () => ({
        data: {},
        text: 'карта',
        image: new Uint8Array([137, 80, 78, 71]),
      }));
    });
    const client = await connect(testApp({ modules: [links('alpha')], tools: [pictureTool] }));
    const result = await client.callTool({ name: 'picture', arguments: {} });
    expect((result.content as { type: string }[]).map((block) => block.type)).toEqual(['text', 'image']);
    expect((result.content as { type: string; data?: string; mimeType?: string }[])[1]).toEqual({ type: 'image', data: 'iVBORw==', mimeType: 'image/png' });
  });

  test('MapsError превращается в ошибку, которую агент может прочитать', async () => {
    const client = await connect(testApp({ modules: [links('alpha')], tools: [linkTool] }));
    const result = await client.callTool({ name: 'make_link', arguments: { fail: true } });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe('[provider_unavailable] alpha: сервис не ответил. Повторите позже.');
  });

  test('maps_status возвращает отчёт целиком', async () => {
    const app = testApp({ modules: [links('alpha')], tools: [linkTool] });
    const result = await (await connect(app)).callTool({ name: 'maps_status', arguments: {} });
    expect(result.structuredContent).toEqual({ ...app.report, quotas: [] });
  });

  test('бюджет запросов: сверх бюджета — quota_exhausted, maps_status показывает остаток', async () => {
    const counted = defineModule({
      id: 'counted',
      attribution: 'Данные counted',
      provides: ['links'],
      init: (context) => {
        const quota = context.quota(2);
        const point = () => {
          quota.take();
          return 'https://counted.test/point';
        };
        return { links: { maxRoutePoints: 20, point, search: point, route: point } };
      },
    });
    const client = await connect(testApp({ modules: [counted], tools: [linkTool] }));
    await client.callTool({ name: 'make_link', arguments: {} });
    await client.callTool({ name: 'make_link', arguments: {} });
    const third = await client.callTool({ name: 'make_link', arguments: {} });
    expect(third.isError).toBe(true);
    expect(textOf(third)).toContain('[quota_exhausted] counted: суточный бюджет 2 запросов исчерпан.');

    const status = await client.callTool({ name: 'maps_status', arguments: {} });
    expect((status.structuredContent as { quotas: unknown[] }).quotas).toEqual([
      { module: 'counted', used: 2, budget: 2, left: 0, resets_at: expect.any(String) },
    ]);
    expect(textOf(status)).toContain('counted: осталось 0 из 2 запросов');
  });
});
