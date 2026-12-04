import { expect, test } from "bun:test";
import { desktopGatewayProvider, gatewayProvider } from "./gateway";
import { computerTools, Harness } from './harness';
import { desktopTools } from './desktop-tools';
import { NativeSession } from './native-session';
import { validate } from '../../gateway/src/index';
import { normalizeContext } from "@earendil-works/pi-ai/utils/transcript";
import { GATEWAY_MODEL, HYDROGEN_MODEL } from '../shared/models';

test("gateway uses Pi's real Chat Completions adapter and runtime credential", async () => {
  const received: { payload?: any; auth?: string | null } = {};
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(r) {
    received.auth = r.headers.get("authorization"); received.payload = await r.json();
    return new Response('data: {"id":"test","choices":[{"index":0,"delta":{"role":"assistant","content":"KAJI_OK"}}]}\n\ndata: {"id":"test","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', { headers: { "content-type": "text/event-stream" } });
  } });
  try {
    const token = "a".repeat(64), provider = gatewayProvider(token, `http://127.0.0.1:${server.port}/v1`);
    const result = await (await provider.streamFn(provider.model, normalizeContext({ messages: [{ role: "user", content: "Hello", timestamp: Date.now() }] }), {})).result();
    expect(result.stopReason).toBe("stop"); expect(result.content).toEqual([{ type: "text", text: "KAJI_OK" }]); expect(provider.model.input).toEqual(["text", "image"]);
    expect(received.auth).toBe(`Bearer ${token}`); expect(received.payload).toMatchObject({ model: "deepseek-v4.1-flash", stream: true, max_tokens: 4096, reasoning_effort: "low" });
    expect(received.payload.store).toBeUndefined(); expect(received.payload.prompt_cache_key).toBeUndefined();
  } finally { server.stop(true); }
});

test('Hydrogen completes in the desktop adapter when the SSE stream ends after stop', async () => {
  let payload: unknown;
  const server = Bun.serve({ port: 0, hostname: '127.0.0.1', async fetch(request) {
    payload = validate(await request.json());
    const frames = [
      { delta: { role: 'assistant', content: 'KAJI_' } },
      { delta: { content: 'HYDROGEN_OK' } },
      { delta: {}, finish_reason: 'stop' },
    ];
    const events = frames.map(frame => `data: ${JSON.stringify({ model: 'gemini-4-hydrogen', choices: [{ index: 0, ...frame }] })}\n\n`);
    return new Response(events.join(''), { headers: { 'content-type': 'text/event-stream' } });
  } });
  try {
    const provider = desktopGatewayProvider('a'.repeat(64), `http://127.0.0.1:${server.port}/v1`, HYDROGEN_MODEL.id);
    const context = normalizeContext({ messages: [{ role: 'user', content: 'Hello', timestamp: Date.now() }] });
    const stream = await provider.streamFn(provider.model, context, {});
    expect(await stream.result()).toMatchObject({ stopReason: 'stop', content: [{ type: 'text', text: 'KAJI_HYDROGEN_OK' }] });
    expect(payload).toMatchObject({ model: HYDROGEN_MODEL.id, stream: true, reasoning_effort: 'high' });
  } finally { server.stop(true); }
});

test.each([
  [GATEWAY_MODEL.id, HYDROGEN_MODEL.id],
  [HYDROGEN_MODEL.id, GATEWAY_MODEL.id],
] as const)('routes text turns to %s and captures to %s within the image limit', async (reasoningModel, visionModel) => {
  const turns: Array<{ model: string; images: number }> = [];
  let requests = 0;
  const server = Bun.serve({ port: 0, hostname: '127.0.0.1', async fetch(request) {
    const payload = await request.json();
    validate(payload);
    const images = payload.messages.flatMap((message: any) => message.content ?? []).filter((part: any) => part.type === 'image_url').length;
    turns.push({ model: payload.model, images });
    const turn = requests++;
    const delta = turn < 4
      ? { role: 'assistant', tool_calls: [{ index: 0, id: `capture-${turn}`, type: 'function', function: { name: 'desktop_capture', arguments: '{"windowId":"w-test"}' } }] }
      : { role: 'assistant', content: 'The requested panel is visible.' };
    const frames = [{ delta }, { delta: {}, finish_reason: turn < 4 ? 'tool_calls' : 'stop' }];
    return new Response(frames.map(frame => `data: ${JSON.stringify({ id: `turn-${turn}`, choices: [{ index: 0, ...frame }] })}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
  } });
  try {
    let captures = 0;
    const native = NativeSession.managed({
      async request(command) {
        if (command.command === 'status') return { phase: 'active', inspection_required: false, verification_pending: false };
        if (command.command === 'capture_window') return { captureId: `c-${++captures}`, pngBase64: 'iVBORw0KGgo=' };
        throw new Error(`Unexpected command: ${command.command}`);
      },
      async close() {},
    });
    const provider = desktopGatewayProvider('a'.repeat(64), `http://127.0.0.1:${server.port}/v1`, reasoningModel, visionModel);
    const harness = new Harness(native, provider.model, provider.streamFn, undefined, undefined, desktopTools(native, 'guide', () => {}, () => {}));
    expect(await harness.prompt('Look for the panel.')).toMatchObject({ state: 'finished', answer: 'The requested panel is visible.' });
    expect(captures).toBe(4);
    expect(turns).toEqual([
      { model: reasoningModel, images: 0 },
      ...[1, 2, 3, 3].map(images => ({ model: visionModel, images })),
    ]);
  } finally { server.stop(true); }
});
test("gateway requires an explicit runtime token and secure endpoint", () => {
  expect(() => gatewayProvider("")).toThrow();
  for (const url of ["http://public.test/v1", "https://user:pass@example.test/v1", "https://example.test/v1?key=secret", "https://example.test/anything"]) expect(() => gatewayProvider("a".repeat(64), url)).toThrow();
});

test.each([401, 403])('desktop retains the same device credential when chat returns %d', async status => {
  const calls: string[] = [];
  const token = `kd_${'a'.repeat(64)}`;
  let enrolled = false;
  const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch(request) {
    const path = new URL(request.url).pathname;
    calls.push(`${request.method} ${path}`);
    expect(request.headers.get('authorization')).toBe(`Bearer ${token}`);
    if (path.endsWith('/session')) return Response.json({}, { status: 401 });
    if (path.endsWith('/enroll')) {
      enrolled = true;
      return Response.json({ connected: true });
    }
    if (!enrolled) return Response.json({ error: { message: 'Authentication required' } }, { status });
    return new Response('data: {"id":"test","choices":[{"index":0,"delta":{"content":"Ready"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
  } });
  try {
    const { model, streamFn } = desktopGatewayProvider(token, `http://127.0.0.1:${server.port}/v1`);
    const context = normalizeContext({ messages: [{ role: 'user', content: 'Hello', timestamp: Date.now() }] });
    const result = await (await streamFn(model, context, {})).result();
    if (status === 401) {
      expect(result).toMatchObject({ stopReason: 'stop', content: [{ type: 'text', text: 'Ready' }] });
      expect(calls).toEqual(['POST /v1/chat/completions', 'GET /v1/devices/session', 'POST /v1/devices/enroll', 'POST /v1/chat/completions']);
    } else {
      expect(result.stopReason).toBe('error');
      expect(calls).toEqual(['POST /v1/chat/completions']);
    }
  } finally { server.stop(true); }
});

test('desktop reports provider failures and rate limits without a second model request', async () => {
  const models: string[] = [];
  let failure = 502;
  const server = Bun.serve({ port: 0, hostname: '127.0.0.1', async fetch(request) {
    const { model } = await request.json();
    models.push(model);
    return Response.json({ error: { message: 'Model provider request failed' } }, { status: failure });
  } });
  try {
    const provider = desktopGatewayProvider('a'.repeat(64), `http://127.0.0.1:${server.port}/v1`);
    const ask = async ({ streamFn, model }: typeof provider) =>
      (await streamFn(model, normalizeContext({ messages: [{ role: 'user', content: 'Hello', timestamp: Date.now() }] }), {})).result();
    expect(await ask(provider)).toMatchObject({ stopReason: 'error' });
    failure = 429;
    expect(await ask(provider)).toMatchObject({ stopReason: 'error' });
    expect(models).toEqual(['deepseek-v4.1-flash', 'deepseek-v4.1-flash']);
  } finally { server.stop(true); }
});

test('Pi serializes the complete desktop catalog within the deployed gateway contract',async()=>{
  let payload: any;
  const server=Bun.serve({port:0,hostname:'127.0.0.1',async fetch(request){
    payload=await request.json();
    return new Response('data: {"id":"test","choices":[{"index":0,"delta":{"role":"assistant","content":"Ready"}}]}\n\ndata: {"id":"test","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
  }});
  try {
    const native=NativeSession.managed({async request(){throw new Error('Native dispatch is not part of payload serialization');},async close(){}});
    const tools=computerTools(native,()=>{}).concat(desktopTools(native,'assist',()=>{},()=>{}));
    const provider=gatewayProvider('a'.repeat(64),`http://127.0.0.1:${server.port}/v1`);
    await(await provider.streamFn(provider.model,normalizeContext({messages:[{role:'user',content:'Inspect the selected task',timestamp:Date.now()}],tools}),{})).result();
    expect(tools).toHaveLength(17);
    expect(()=>validate(payload)).not.toThrow();
    expect(payload.tools.find((tool:any)=>tool.function.name==='session_status').function.strict).toBe(true);
    expect(payload.tools.some((tool:any)=>tool.function.name==='physical_propose')).toBe(true);
    expect(payload.tools.some((tool:any)=>/execute_physical|confirm|shell/.test(tool.function.name))).toBe(false);
  }finally{server.stop(true);}
});
