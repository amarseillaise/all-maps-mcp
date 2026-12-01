import { describe, expect, test } from 'bun:test';
import { MapsError } from '../src/domain/errors.ts';
import type { Router, TravelMode } from '../src/domain/routing.ts';
import { defineModule } from '../src/modules.ts';
import { createHttpHandler } from '../src/http.ts';
import { routeOptimizeTool } from '../src/tools/route-optimize.ts';
import { connect, testApp, textOf } from './helpers.ts';

const token = '0123456789abcdef0123456789abcdef';
const depot = { lat: 55, lon: 37 };
const p1 = { id: 'p1', lat: 55.1, lon: 37 };
const p2 = { id: 'p2', lat: 55.2, lon: 37 };
function moduleOf(options: { modes?: readonly TravelMode[]; matrix?: Router['matrix'] } = {}) {
  const router: Router = {
    modes: options.modes ?? ['car','truck'],
    async route() { throw new Error('unused'); },
    async matrix(query) {
      if (options.matrix) return options.matrix(query);
      return [
        [{distanceM:0,durationS:0},{distanceM:100,durationS:8},{distanceM:200,durationS:1}],
        [{distanceM:100,durationS:1},{distanceM:0,durationS:0},{distanceM:100,durationS:10}],
        [{distanceM:200,durationS:10},{distanceM:100,durationS:1},{distanceM:0,durationS:0}],
      ];
    },
  };
  return defineModule({ id:'router-test', attribution:'Тестовый роутер', provides:['router'], init:()=>({router}) });
}
const call = (handler: ReturnType<typeof createHttpHandler>, body: unknown) => handler.fetch(new Request('http://maps.test/v1/route_optimize', { method:'POST', headers:{authorization:`Bearer ${token}`,'content-type':'application/json'}, body:JSON.stringify(body) }));

describe('route_optimize', () => {
  test('returns optimal asymmetric order, legs and totals via MCP and REST', async () => {
    const app = testApp({ modules:[moduleOf()], tools:[routeOptimizeTool] });
    const client = await connect(app);
    const result = await client.callTool({ name:'route_optimize', arguments:{depot,points:[p1,p2]} });
    expect(result.structuredContent).toMatchObject({ order:['p2','p1'], optimal:true, total:{distance_m:400,duration_s:3} });
    expect(textOf(result)).toContain('Порядок объезда: p2 → p1');
    const handler = createHttpHandler(app, {token});
    const response = await call(handler,{depot,points:[p1,p2]});
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({order:['p2','p1'],legs:[{from:'depot',to:'p2'},{from:'p2',to:'p1'},{from:'p1',to:'depot'}],total:{distance_m:400,duration_s:3}});
    await handler.close();
  });

  test('rejects duplicate and reserved ids and truck mode mismatch', async () => {
    const client = await connect(testApp({modules:[moduleOf()],tools:[routeOptimizeTool]}));
    for (const points of [[p1,p1],[{...p1,id:'depot'}]]) {
      const result = await client.callTool({name:'route_optimize',arguments:{depot,points}});
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('[invalid_input]');
    }
    const mismatch = await client.callTool({name:'route_optimize',arguments:{depot,points:[p1],mode:'car',truck:{weight_t:10}}});
    expect(textOf(mismatch)).toContain('только с режимом truck');
  });

  test('maps missing routes to REST point_ids and provider points to matching ids', async () => {
    const missing = moduleOf({matrix:async()=>[[{distanceM:0,durationS:0},null,null],[null,{distanceM:0,durationS:0},null],[null,null,{distanceM:0,durationS:0}]]});
    const handler = createHttpHandler(testApp({modules:[missing],tools:[routeOptimizeTool]}),{token});
    const response = await call(handler,{depot,points:[p1,p2]});
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({error:{code:'no_route',point_ids:['depot','p1','p2']}});
    await handler.close();

    const samePoint = {lat:55.1,lon:37};
    const pointsError = moduleOf({matrix:async()=>{throw new MapsError('no_route','недоступно.',{module:'router-test',hint:'Измените точки.',points:[samePoint]});}});
    const client = await connect(testApp({modules:[pointsError],tools:[routeOptimizeTool]}));
    const result = await client.callTool({name:'route_optimize',arguments:{depot,points:[{id:'p1',...samePoint},{id:'p2',...samePoint}]}});
    expect(textOf(result)).toContain('Точки: p1, p2.');
  });

  test('omits truck from schema for a router without truck mode', async () => {
    const client = await connect(testApp({modules:[moduleOf({modes:['car']})],tools:[routeOptimizeTool]}));
    const {tools}=await client.listTools();
    const schema=tools.find((item)=>item.name==='route_optimize')?.inputSchema as {properties?:Record<string,unknown>};
    expect(schema.properties).not.toHaveProperty('truck');
  });
});
