import { describe, expect, test } from 'bun:test';
import { createHttp, type Fetch } from '../src/platform/http.ts';
import { createValhalla } from '../src/providers/osm/valhalla.ts';
import { planMatrix } from '../src/providers/osm/valhalla-matrix.ts';

const TVER = { lat: 56.8587, lon: 35.9176 };
const M11 = { lat: 56.2037142, lon: 36.8238464 };
const RED = { lat: 55.7539, lon: 37.6208 };
type Fixture = { status: number; body: unknown };
async function fixture(name: string): Promise<Fixture> { return await Bun.file(`${import.meta.dir}/fixtures/valhalla/${name}.json`).json() as Fixture; }

describe('planMatrix', () => {
  test('chunks nearby points and separates all long pairs without exceeding 100 cells', () => {
    const points = Array.from({ length: 31 }, (_, i) => ({ lat: i < 16 ? 55 + i * 0.001 : 56.8 + i * 0.001, lon: 37 + i * 0.001 }));
    const plan = planMatrix(points, points);
    const coverage = new Map<string, number>();
    for (const block of plan.blocks) {
      expect(block.sources.length * block.targets.length).toBeLessThanOrEqual(100);
      for (const i of block.sources) for (const j of block.targets) {
        const key = `${i},${j}`; coverage.set(key, (coverage.get(key) ?? 0) + 1);
      }
    }
    for (const [i, j] of plan.pairs) { const key = `${i},${j}`; coverage.set(key, (coverage.get(key) ?? 0) + 1); }
    for (let i=0;i<31;i++) for (let j=0;j<31;j++) {
      const count = coverage.get(`${i},${j}`) ?? 0;
      expect(count).toBe(1);
      if (i !== j && Math.abs(points[i]!.lat - points[j]!.lat) > 1) expect(plan.pairs).toContainEqual([i,j]);
    }
    const near = planMatrix(points.slice(0,3), points.slice(0,3));
    expect(near.blocks).toEqual([{ sources: [0,1,2], targets: [0,1,2] }]);
    expect(near.pairs).toEqual([]);
    expect(planMatrix([TVER, TVER], [TVER]).pairs).toEqual([]);
  });
});

describe('Valhalla matrix executor', () => {
  test('refills the recorded null cell via /route and logs exactly once', async () => {
    const records = { locate: await fixture('truck-locate'), matrix: await fixture('truck-matrix-tver-m11'), forward: await fixture('truck-route-tver-m11'), reverse: await fixture('truck-route-m11-tver') };
    const calls: { path: string; body: Record<string, unknown> }[] = [];
    const logs: string[] = [];
    const fetch: Fetch = async (url, init) => {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>; calls.push({ path: url.pathname, body });
      const record = url.pathname.endsWith('/locate') ? records.locate : url.pathname.endsWith('/sources_to_targets') ? records.matrix : ((body.locations as {lat:number;lon:number}[])[0]?.lat === TVER.lat ? records.forward : records.reverse);
      return Response.json(record.body, { status: record.status });
    };
    const router = createValhalla(createHttp({ module: 'valhalla', userAgent: 'test', fetch }), 'https://valhalla.test', (line) => logs.push(line));
    const cells = await router.matrix({ origins: [TVER, M11], destinations: [TVER, M11], mode: 'truck', truck: { weightT: 10 } });
    expect(cells[1]?.[0]).toEqual({ distanceM: 101099, durationS: 4944 });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain('/route');
    expect(calls.map(({path}) => path)).toEqual(['/locate','/sources_to_targets','/route']);
    for (const call of calls) expect(call.body.costing_options).toEqual({ truck: { weight: 10 } });
    expect((calls[0]?.body.locations as Record<string, unknown>[])[0]).toMatchObject({ radius: 200, search_cutoff: 1000 });
  });

  test('routes both directions of long pairs without requesting them in the matrix', async () => {
    const locate = await fixture('truck-locate');
    const matrix = await fixture('truck-matrix-tver-m11');
    const routes = [await fixture('truck-route-redsquare-tver'), await fixture('truck-route-tver-redsquare')];
    const paths: string[] = [];
    let routeIndex = 0;
    const fetch: Fetch = async (url) => {
      paths.push(url.pathname);
      const data = url.pathname.endsWith('/locate') ? locate : url.pathname.endsWith('/sources_to_targets') ? matrix : routes[routeIndex++]!;
      return Response.json(data.body, { status: data.status });
    };
    const router = createValhalla(createHttp({ module: 'valhalla', userAgent: 'test', fetch }), 'https://valhalla.test');
    const cells = await router.matrix({ origins: [RED, TVER], destinations: [RED, TVER], mode: 'truck', truck: { weightT: 10 } });
    expect(cells[0]?.[1]).not.toBeNull(); expect(cells[1]?.[0]).not.toBeNull();
    expect(paths).toEqual(['/locate','/sources_to_targets','/sources_to_targets','/route','/route']);
  });

  test('reports all unconnected locate points and maps matrix error 170', async () => {
    const locate = await fixture('truck-locate-water');
    const reservoir = { lat: 58.45, lon: 38.35 };
    const noRoadFetch: Fetch = async (url) => Response.json(url.pathname.endsWith('/locate') ? [((locate.body as unknown[]).at(-1))] : {});
    const noRoadRouter = createValhalla(createHttp({ module:'valhalla', userAgent:'test', fetch:noRoadFetch }), 'https://valhalla.test');
    await expect(noRoadRouter.matrix({origins:[reservoir],destinations:[reservoir],mode:'truck'})).rejects.toMatchObject({code:'no_route',points:[reservoir]});

    const disconnected = await fixture('truck-matrix-unconnected');
    const connectedLocate = await fixture('truck-locate');
    const disconnectedFetch: Fetch = async (url) => {
      const data = url.pathname.endsWith('/locate') ? connectedLocate : disconnected;
      return Response.json(data.body, {status:data.status});
    };
    const router = createValhalla(createHttp({module:'valhalla',userAgent:'test',fetch:disconnectedFetch}),'https://valhalla.test');
    await expect(router.matrix({origins:[TVER],destinations:[M11],mode:'truck',truck:{weightT:10}})).rejects.toMatchObject({code:'no_route',message:'точки в несвязанных частях дорожной сети.'});
  });
});
