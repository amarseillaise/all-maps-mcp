import { describe, expect, test } from 'bun:test';
import { MapsError } from '../src/domain/errors.ts';
import type { MatrixCell, Router, TravelMode } from '../src/domain/routing.ts';
import { defineModule } from '../src/modules.ts';
import { distanceMatrixTool } from '../src/tools/distance-matrix.ts';
import { connect, testApp, textOf } from './helpers.ts';

const matrixData: MatrixCell[][] = [
  [{ distanceM: 1_250, durationS: 1_800 }, null],
  [{ distanceM: 850, durationS: 3_600 }, { distanceM: 3_000, durationS: 5_400 }],
];

function routerModule(options: { modes?: readonly TravelMode[]; fail?: boolean } = {}) {
  let receivedMode: TravelMode | undefined;
  const router: Router = {
    modes: options.modes ?? ['car', 'walk', 'bike'],
    async route() { throw new Error('unused'); },
    async matrix(query) {
      receivedMode = query.mode;
      if (options.fail) throw new MapsError('provider_unavailable', 'таблица недоступна.', { module: 'stub', hint: 'Повторите позже.' });
      return matrixData;
    },
  };
  return {
    module: defineModule({ id: 'stub', attribution: 'Тестовый источник', provides: ['router'], init: () => ({ router }) }),
    receivedMode: () => receivedMode,
  };
}

describe('distance_matrix', () => {
  test('возвращает матрицу, null и компактный текст с режимом car по умолчанию', async () => {
    const stub = routerModule();
    const client = await connect(testApp({ modules: [stub.module], tools: [distanceMatrixTool] }));
    const result = await client.callTool({
      name: 'distance_matrix',
      arguments: { origins: [{ lat: 55.75, lon: 37.62 }, { lat: 56, lon: 36 }], destinations: [{ lat: 55, lon: 37 }, { lat: 54, lon: 38 }] },
    });
    expect(stub.receivedMode()).toBe('car');
    expect(result.structuredContent).toEqual({
      matrix: [[{ distance_m: 1_250, duration_s: 1_800 }, null], [{ distance_m: 850, duration_s: 3_600 }, { distance_m: 3_000, duration_s: 5_400 }]],
      source: 'stub', attribution: 'Тестовый источник',
    });
    expect(textOf(result)).toContain('Откуда 1 → куда 1: 1,3 км, 30 мин');
    expect(textOf(result)).toContain('Откуда 1 → куда 2: недостижимо');
    expect(textOf(result)).toContain('Откуда 2 → куда 1: 850 м, 1 ч');
    expect(textOf(result)).toContain('Источник: Тестовый источник.');
  });

  test('enum режима строится по порту без truck', async () => {
    const stub = routerModule();
    const client = await connect(testApp({ modules: [stub.module], tools: [distanceMatrixTool] }));
    const { tools } = await client.listTools();
    const schema = tools.find((tool) => tool.name === 'distance_matrix')?.inputSchema as unknown as { properties?: { mode?: { enum?: string[] } } };
    expect(schema.properties?.mode?.enum).toEqual(['car', 'walk', 'bike']);
  });

  test('ошибка Router становится читаемой ошибкой MCP', async () => {
    const stub = routerModule({ fail: true });
    const client = await connect(testApp({ modules: [stub.module], tools: [distanceMatrixTool] }));
    const result = await client.callTool({ name: 'distance_matrix', arguments: { origins: [{ lat: 0, lon: 0 }], destinations: [{ lat: 1, lon: 1 }] } });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toBe('[provider_unavailable] stub: таблица недоступна. Повторите позже.');
  });

  test('регистрация падает, если модуль не объявил car', () => {
    const stub = routerModule({ modes: ['walk', 'bike'] });
    expect(() => testApp({ modules: [stub.module], tools: [distanceMatrixTool] }).createServer()).toThrow('не объявил обязательный режим car');
  });
});
