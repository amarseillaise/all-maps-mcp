import { describe, expect, test } from 'bun:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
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
const matrix3 = [
  [{distanceM:0,durationS:0},{distanceM:100,durationS:8},{distanceM:200,durationS:1}],
  [{distanceM:100,durationS:1},{distanceM:0,durationS:0},{distanceM:100,durationS:10}],
  [{distanceM:200,durationS:10},{distanceM:100,durationS:1},{distanceM:0,durationS:0}],
];
/** What the tests expect of `matrix3`: the asymmetric optimum goes depot → p2 → p1 → depot. */
const expected = {order:['p2','p1'],legs:[{from:'depot',to:'p2'},{from:'p2',to:'p1'},{from:'p1',to:'depot'}],total:{distance_m:400,duration_s:3}};

function moduleOf(options: { modes?: readonly TravelMode[]; matrix?: Router['matrix'] } = {}) {
  const calls = { matrix: 0 };
  const router: Router = {
    modes: options.modes ?? ['car','truck'],
    async route() { throw new Error('unused'); },
    async matrix(query) {
      calls.matrix += 1;
      return options.matrix ? options.matrix(query) : matrix3;
    },
  };
  return { calls, module: defineModule({ id:'router-test', attribution:'Тестовый роутер', provides:['router'], init:()=>({router}) }) };
}

/** A matrix the test releases by hand: proves the start does not wait for the router. */
function gatedMatrix() {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  return { release, matrix: async () => { await gate; return matrix3; } };
}

const post = (handler: ReturnType<typeof createHttpHandler>, tool: string, body: unknown) =>
  handler.fetch(new Request(`http://maps.test/v1/${tool}`, { method:'POST', headers:{authorization:`Bearer ${token}`,'content-type':'application/json'}, body:JSON.stringify(body) }));

type TaskAnswer = { task_id: string; status: string; result?: Record<string, unknown>; error?: Record<string, unknown> };

/** Asks task_status until the task leaves `working`: the stub answers within a few ticks. */
async function finishedOverRest(handler: ReturnType<typeof createHttpHandler>, taskId: string): Promise<TaskAnswer> {
  for (let attempt = 0; attempt < 200; attempt++) {
    const response = await post(handler, 'task_status', { task_id: taskId });
    expect(response.status).toBe(200);
    const answer = await response.json() as TaskAnswer;
    if (answer.status !== 'working') return answer;
    await Bun.sleep(5);
  }
  throw new Error('the task did not finish');
}

async function finishedOverMcp(client: Client, taskId: string) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const result = await client.callTool({ name:'task_status', arguments:{task_id:taskId} });
    if ((result.structuredContent as TaskAnswer).status !== 'working') return result;
    await Bun.sleep(5);
  }
  throw new Error('the task did not finish');
}

/** An MCP client over the handler's own authenticated /mcp. */
async function connectHttp(handler: ReturnType<typeof createHttpHandler>): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL('http://maps.test/mcp'), {
    fetch: (url, init) => {
      const headers = new Headers(init?.headers);
      headers.set('authorization', `Bearer ${token}`);
      return handler.fetch(new Request(String(url), { ...init, headers }));
    },
  });
  const client = new Client({ name: 'route-optimize-test', version: '0' });
  await client.connect(transport);
  return client;
}

describe('route_optimize', () => {
  test('REST: starts at once with 202, then task_status goes working → completed with the optimal order', async () => {
    const gated = gatedMatrix();
    const { module } = moduleOf({ matrix: gated.matrix });
    const handler = createHttpHandler(testApp({ modules:[module], tools:[routeOptimizeTool] }), {token});

    // The router has not answered yet, and the start has: the caller is not held for minutes.
    const started = await post(handler, 'route_optimize', {depot,points:[p1,p2]});
    expect(started.status).toBe(202);
    const { task_id, ...rest } = await started.json() as TaskAnswer;
    expect(rest).toEqual({ status:'working' });
    expect(task_id).toBeTruthy();

    const working = await post(handler, 'task_status', { task_id });
    expect(working.status).toBe(200);
    expect(await working.json()).toEqual({ task_id, status:'working' });

    gated.release();
    const done = await finishedOverRest(handler, task_id);
    expect(done).toMatchObject({ task_id, status:'completed', result:{ ...expected, optimal:true, source:'router-test', attribution:'Тестовый роутер' } });
    expect(done.error).toBeUndefined();
    // A finished task can be read again.
    expect(await finishedOverRest(handler, task_id)).toEqual(done);
    await handler.close();
  });

  test('MCP: start → task_status → completed, with the tool text and the attribution line', async () => {
    const client = await connect(testApp({ modules:[moduleOf().module], tools:[routeOptimizeTool] }));
    const started = await client.callTool({ name:'route_optimize', arguments:{depot,points:[p1,p2]} });
    expect(started.isError).toBeFalsy();
    const { task_id, status } = started.structuredContent as TaskAnswer;
    expect(status).toBe('working');
    expect(textOf(started)).toContain('task_status');
    expect(textOf(started)).toContain(task_id);

    const done = await finishedOverMcp(client, task_id);
    expect(done.isError).toBeFalsy();
    expect(done.structuredContent).toMatchObject({ task_id, status:'completed', result:{ ...expected, optimal:true } });
    expect(textOf(done)).toContain('Порядок объезда: p2 → p1');
    expect(textOf(done)).toContain('Источник: Тестовый роутер.');
  });

  test('a task started over REST is visible through /mcp task_status, and the other way round', async () => {
    const app = testApp({ modules:[moduleOf().module], tools:[routeOptimizeTool] });
    const handler = createHttpHandler(app, {token});
    const client = await connectHttp(handler);

    const { task_id } = await (await post(handler, 'route_optimize', {depot,points:[p1,p2]})).json() as TaskAnswer;
    const overMcp = await finishedOverMcp(client, task_id);
    expect(overMcp.structuredContent).toMatchObject({ task_id, status:'completed', result:expected });

    const started = await client.callTool({ name:'route_optimize', arguments:{depot,points:[p1,p2]} });
    const mcpTask = (started.structuredContent as TaskAnswer).task_id;
    expect(await finishedOverRest(handler, mcpTask)).toMatchObject({ status:'completed', result:expected });
    await client.close();
    await handler.close();
  });

  test('REST: input errors are 400 at once and no task is started', async () => {
    const { calls, module } = moduleOf();
    const handler = createHttpHandler(testApp({ modules:[module], tools:[routeOptimizeTool] }), {token});
    const many = Array.from({ length: 31 }, (_, i) => ({ id:`q${i}`, lat:55 + i / 1000, lon:37 }));
    const cases: [string, unknown, string][] = [
      ['no points', { depot, points: [] }, 'points'],
      ['more than 30 points', { depot, points: many }, 'points'],
      ['duplicate ids', { depot, points: [p1, p2, p1] }, 'points.2.id: Повторяется id «p1». Задайте каждой точке уникальный id.'],
      ['the depot id', { depot, points: [{ ...p1, id:'depot' }] }, 'points.0.id: id «depot» зарезервирован для депо. Выберите для точки другой id.'],
      ['truck with another mode', { depot, points: [p1], mode:'car', truck:{ weight_t:10 } }, 'truck: Параметры truck можно передать только с режимом truck. Укажите mode «truck» или уберите truck.'],
      ['truck with the default mode', { depot, points: [p1], truck:{ weight_t:10 } }, 'truck: Параметры truck можно передать только с режимом truck.'],
    ];
    for (const [name, body, message] of cases) {
      const response = await post(handler, 'route_optimize', body);
      expect({ name, status: response.status }).toEqual({ name, status: 400 });
      const answer = await response.json() as { error: { code: string; message: string }; task_id?: string };
      expect(answer.task_id).toBeUndefined();
      expect(answer.error.code).toBe('invalid_input');
      expect(answer.error.message).toContain(message);
    }
    // Duplicates and the depot id are reported together, each at its own field.
    const both = await (await post(handler, 'route_optimize', { depot, points: [p1, p1, { ...p2, id:'depot' }] })).json() as { error: { message: string } };
    expect(both.error.message).toContain('points.1.id');
    expect(both.error.message).toContain('points.2.id');

    const ok = await post(handler, 'route_optimize', { depot, points: [p1], mode:'truck', truck:{ weight_t:10 } });
    expect(ok.status).toBe(202);
    // Only the last, valid request reached the router: the rejected ones never became tasks.
    await finishedOverRest(handler, (await ok.json() as TaskAnswer).task_id);
    expect(calls.matrix).toBe(1);
    await handler.close();
  });

  test('MCP: input errors are rejected at once and name the field and the hint', async () => {
    const { calls, module } = moduleOf();
    const client = await connect(testApp({ modules:[module], tools:[routeOptimizeTool] }));
    for (const [points, field] of [[[p1,p1],'points.1.id'],[[{...p1,id:'depot'}],'points.0.id']] as const) {
      const result = await client.callTool({name:'route_optimize',arguments:{depot,points}});
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain(field);
      expect(result.structuredContent).toBeUndefined();
    }
    const mismatch = await client.callTool({name:'route_optimize',arguments:{depot,points:[p1],mode:'car',truck:{weight_t:10}}});
    expect(mismatch.isError).toBe(true);
    expect(textOf(mismatch)).toContain('только с режимом truck');
    expect(textOf(mismatch)).toContain('Укажите mode «truck»');
    expect(calls.matrix).toBe(0);
  });

  test('a failed task keeps point_ids over REST and shows the error text over MCP, not as an error', async () => {
    const missing = moduleOf({matrix:async()=>[[{distanceM:0,durationS:0},null,null],[null,{distanceM:0,durationS:0},null],[null,null,{distanceM:0,durationS:0}]]}).module;
    const handler = createHttpHandler(testApp({modules:[missing],tools:[routeOptimizeTool]}),{token});
    const started = await post(handler,'route_optimize',{depot,points:[p1,p2]});
    expect(started.status).toBe(202);
    const failed = await finishedOverRest(handler,(await started.json() as TaskAnswer).task_id);
    expect(failed.status).toBe('failed');
    expect(failed.result).toBeUndefined();
    expect(failed.error).toMatchObject({code:'no_route',module:'router-test',hint:'Проверьте координаты и дороги у этих точек.',point_ids:['depot','p1','p2']});
    await handler.close();

    const samePoint = {lat:55.1,lon:37};
    const error = new MapsError('no_route','недоступно.',{module:'router-test',hint:'Измените точки.',points:[samePoint]});
    const pointsError = moduleOf({matrix:async()=>{throw error;}}).module;
    const client = await connect(testApp({modules:[pointsError],tools:[routeOptimizeTool]}));
    const start = await client.callTool({name:'route_optimize',arguments:{depot,points:[{id:'p1',...samePoint},{id:'p2',...samePoint}]}});
    const result = await finishedOverMcp(client,(start.structuredContent as TaskAnswer).task_id);
    expect(result.isError).toBeFalsy();
    expect(textOf(result)).toBe('[no_route] router-test: недоступно. Точки: p1, p2. Измените точки.');
    expect(result.structuredContent).toMatchObject({status:'failed',error:{code:'no_route',point_ids:['p1','p2']}});
  });

  test('an unknown task_id is not_found: 404 over REST, an error with the hint over MCP', async () => {
    const app = testApp({ modules:[moduleOf().module], tools:[routeOptimizeTool] });
    const handler = createHttpHandler(app, {token});
    const response = await post(handler, 'task_status', { task_id:'nope' });
    expect(response.status).toBe(404);
    const body = await response.json() as { error: { code: string; message: string; hint: string } };
    expect(body.error.code).toBe('not_found');
    expect(body.error.hint).toContain('заново');
    await handler.close();

    const result = await (await connect(app)).callTool({ name:'task_status', arguments:{ task_id:'nope' } });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('[not_found]');
  });

  test('task_status needs a task_id', async () => {
    const handler = createHttpHandler(testApp({ modules:[moduleOf().module], tools:[routeOptimizeTool] }), {token});
    const response = await post(handler, 'task_status', {});
    expect(response.status).toBe(400);
    expect((await response.json() as { error: { message: string } }).error.message).toContain('task_id');
    await handler.close();
  });

  test('MCP lists the start shape as the output of route_optimize and the result shape inside task_status', async () => {
    const client = await connect(testApp({modules:[moduleOf().module],tools:[routeOptimizeTool]}));
    const {tools}=await client.listTools();
    expect(tools.map((tool)=>tool.name)).toEqual(['maps_status','route_optimize','task_status']);
    const start=tools.find((tool)=>tool.name==='route_optimize')!;
    // The refined input still has a JSON Schema.
    expect(Object.keys((start.inputSchema as {properties:Record<string,unknown>}).properties)).toEqual(expect.arrayContaining(['depot','points','mode']));
    expect(Object.keys((start.outputSchema as {properties:Record<string,unknown>}).properties).sort()).toEqual(['status','task_id']);
    const status=tools.find((tool)=>tool.name==='task_status')!;
    const output=status.outputSchema as {type:string;properties:Record<string,{properties?:Record<string,unknown>}>};
    expect(output.type).toBe('object');
    expect(Object.keys(output.properties).sort()).toEqual(['error','result','status','task_id']);
    expect(Object.keys(output.properties.result!.properties!)).toEqual(expect.arrayContaining(['order','legs','total','optimal','source','attribution']));
  });

  test('omits truck from schema for a router without truck mode', async () => {
    const client = await connect(testApp({modules:[moduleOf({modes:['car']}).module],tools:[routeOptimizeTool]}));
    const {tools}=await client.listTools();
    const schema=tools.find((item)=>item.name==='route_optimize')?.inputSchema as {properties?:Record<string,unknown>};
    expect(schema.properties).not.toHaveProperty('truck');
  });
});
