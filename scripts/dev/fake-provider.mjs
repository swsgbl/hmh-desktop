/**
 * 替身模型服务(开发工具,不随产品发布):OpenAI 兼容的 POST /v1/chat/completions,SSE 流式。
 * 没有真实密钥、不花模型额度,让一个隔离的真实内核把各种模型侧情形走完(WDRV1)。
 *
 *   node scripts/dev/fake-provider.mjs [--port=5099]
 *   POST /scenario {name, keep?, ...参数}   设定下一条请求怎么走;keep=true 时一直沿用
 *   POST /scenario {name, match, ...参数}   给请求体里含 match 这段文字的请求常设一个场景(可以并存多个);
 *                                           一次请求命中多个时,正文里出现得最靠后的那个算 —— 多轮对话里
 *                                           最靠后的就是最新一条用户消息。不带 name 只给 match = 撤掉。
 *   GET  /scenario                          当前场景与收到的每条请求的记录
 *   POST /v1/chat/completions               OpenAI 兼容;stream:true 走 SSE
 *
 * 场景:ok(默认)/ slow / reasoning / rate-limited / cut / idle / unauthorized(401)/ server-error(500),
 * 默认参数见 DEFAULTS。内核对瞬时失败会重试六次,所以不带 match 的失败类场景要带 keep:true,否则重试会落到默认的 ok 上。
 * 只监听回环地址;不校验密钥,也不记录 Authorization 的值。
 */
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

export const SCENARIOS = Object.freeze(['ok', 'slow', 'reasoning', 'rate-limited', 'cut', 'idle', 'unauthorized', 'server-error']);

/** 各场景的默认参数(毫秒 / 片数)。idle 要长过内核的空闲守卫(provider.ts consumeStream:180 秒)。 */
export const DEFAULTS = Object.freeze({
  ok: { chunks: 4, chunkMs: 120 },
  slow: { firstChunkMs: 8_000, chunks: 3, chunkMs: 120 },
  reasoning: { reasoningLines: 6, chunks: 3, chunkMs: 120 },
  'rate-limited': {},
  cut: { chunksBeforeCut: 3, chunkMs: 250 },
  idle: { idleMs: 185_000, chunkMs: 0 },
  unauthorized: {},
  'server-error': {},
});

const ERROR_BODIES = Object.freeze({
  'rate-limited': (model) => ({ error: { message: `Rate limit reached for ${model} on requests per min (RPM): Limit 60, Used 60, Requested 1.`, type: 'requests', param: null, code: 'rate_limit_exceeded' } }),
  unauthorized: (model) => ({ error: { message: `Incorrect API key provided for ${model}. You can find your API key at https://platform.example.com/account/api-keys.`, type: 'invalid_request_error', param: null, code: 'invalid_api_key' } }),
  'server-error': () => ({ error: { message: 'The server had an error while processing your request. Sorry about that!', type: 'server_error', param: null, code: null } }),
});
const ERROR_STATUS = Object.freeze({ 'rate-limited': 429, unauthorized: 401, 'server-error': 500 });

const ANSWER_CHUNKS = Object.freeze(['This ', 'is ', 'the fake ', 'provider answering. ']);
const THOUGHTS = Object.freeze([
  'The user sent a message. ',
  'I should answer briefly. ',
  'Nothing here needs a tool. ',
  'I will keep the reply short. ',
  'The answer is ready. ',
  'Sending it now. ',
]);
const CREATED = 1700000000;
const MAX_PARAM_MS = 600_000;

export class ScenarioError extends Error {}

/** 场景名 + 参数是否合法;返回规范化后的参数(非法时抛 ScenarioError)。 */
export function scenarioParams(name, params = {}) {
  if (!SCENARIOS.includes(name)) throw new ScenarioError(`unknown scenario ${JSON.stringify(name)}; expected one of ${SCENARIOS.join(', ')}`);
  const defaults = DEFAULTS[name];
  const out = { ...defaults };
  for (const [key, value] of Object.entries(params)) {
    if (key === 'name' || key === 'keep' || key === 'match') continue;
    if (!(key in defaults)) throw new ScenarioError(`scenario ${name} takes no ${key}`);
    if (!Number.isInteger(value) || value < 0 || value > MAX_PARAM_MS) throw new ScenarioError(`${name}.${key} must be an integer in 0..${MAX_PARAM_MS}`);
    out[key] = value;
  }
  return out;
}

const sse = (obj) => `data: ${JSON.stringify(obj)}\n\n`;
const chunkFrame = (n, model, delta, finish = null) => sse({ id: `chatcmpl-fake-${n}`, object: 'chat.completion.chunk', created: CREATED, model, choices: [{ index: 0, delta, finish_reason: finish }] });
const usageFrame = (n) => sse({ id: `chatcmpl-fake-${n}`, object: 'chat.completion.chunk', created: CREATED, model: 'fake', choices: [], usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 } });

/** 一次完整回答的 SSE 帧:角色片 → 若干思考片 → 若干正文片 → 收尾片 → 用量片 → [DONE]。 */
export function answerFrames(n, model, { chunks = 4, reasoningLines = 0 } = {}) {
  const frames = [chunkFrame(n, model, { role: 'assistant', content: '' })];
  for (let i = 0; i < reasoningLines && i < THOUGHTS.length; i++) frames.push(chunkFrame(n, model, { reasoning_content: THOUGHTS[i] }));
  for (let i = 0; i < chunks && i < ANSWER_CHUNKS.length; i++) frames.push(chunkFrame(n, model, { content: ANSWER_CHUNKS[i] }));
  frames.push(chunkFrame(n, model, {}, 'stop'), usageFrame(n), 'data: [DONE]\n\n');
  return frames;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const gone = (res) => res.destroyed || res.writableEnded;

/** 逐帧写出;帧间隔 chunkMs;客户端断开就停。 */
async function play(res, frames, chunkMs) {
  for (const f of frames) {
    if (gone(res)) return false;
    res.write(f);
    await sleep(chunkMs);
  }
  return !gone(res);
}

/** 写完若干帧后不再发送,直到 ms 到期或客户端断开(断开时提前返回)。 */
function hold(res, ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => { res.off('close', onClose); resolve(); }, ms);
    const onClose = () => { clearTimeout(timer); resolve(); };
    res.on('close', onClose);
  });
}

function sseHead(res) {
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' });
}

async function readRaw(req) {
  let raw = '';
  for await (const part of req) {
    raw += part;
    if (raw.length > 8_000_000) throw new ScenarioError('request body too large');
  }
  return raw;
}

function text(res, status, body, type = 'application/json') {
  res.writeHead(status, { 'content-type': type });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

/** 取出下一条请求要走的场景(不带 keep 的只消费一次)。 */
export function takeScenario(state) {
  if (state.pending === null) return { name: 'ok' };
  const sc = state.pending;
  if (sc.keep !== true) state.pending = null;
  return sc;
}

/** 请求体命中的常设场景里出现得最靠后的那个;没有命中就走「下一条」的场景。 */
export function pickScenario(state, rawBody) {
  let best = null;
  let bestAt = -1;
  for (const sc of state.matched) {
    const at = rawBody.lastIndexOf(sc.match);
    if (at > bestAt) { best = sc; bestAt = at; }
  }
  return best ?? takeScenario(state);
}

async function handleChat(req, res, state, rawBody) {
  const body = JSON.parse(rawBody || '{}');
  const sc = pickScenario(state, rawBody);
  const model = typeof body.model === 'string' ? body.model : 'unknown';
  const n = ++state.seq;
  const entry = { n, scenario: sc.name, stream: body.stream === true, model, at: new Date().toISOString(), outcome: '' };
  state.requests.push(entry);
  if (sc.name in ERROR_STATUS) {
    entry.outcome = sc.name;
    return text(res, ERROR_STATUS[sc.name], ERROR_BODIES[sc.name](model));
  }
  if (body.stream !== true) {
    entry.outcome = 'json';
    const content = ANSWER_CHUNKS.join('');
    return text(res, 200, { id: `chatcmpl-fake-${n}`, object: 'chat.completion', created: CREATED, model, choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }], usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 } });
  }
  if (sc.name === 'cut') {
    sseHead(res);
    const frames = answerFrames(n, model, { chunks: sc.chunksBeforeCut });
    const open = await play(res, frames.slice(0, 1 + sc.chunksBeforeCut), sc.chunkMs);
    entry.outcome = open ? 'cut' : 'client-left';
    res.destroy();
    return;
  }
  if (sc.name === 'idle') {
    sseHead(res);
    await play(res, [chunkFrame(n, model, { role: 'assistant', content: '' }), chunkFrame(n, model, { content: ANSWER_CHUNKS[0] })], sc.chunkMs);
    const waited = Date.now();
    await hold(res, sc.idleMs);
    entry.idleWaitedMs = Date.now() - waited;
    entry.outcome = gone(res) ? 'idle-client-left' : 'idle-held';
    if (!res.writableEnded) res.end();
    return;
  }
  if (sc.name === 'slow') await sleep(sc.firstChunkMs);
  if (gone(res)) { entry.outcome = 'client-left'; return; }
  sseHead(res);
  const open = await play(res, answerFrames(n, model, { chunks: sc.chunks, reasoningLines: sc.name === 'reasoning' ? sc.reasoningLines : 0 }), sc.chunkMs);
  entry.outcome = open ? 'completed' : 'client-left';
  if (!gone(res)) res.end();
}

async function handle(req, res, state, log) {
  const { pathname } = new URL(req.url, 'http://127.0.0.1');
  try {
    if (req.method === 'POST' && pathname === '/scenario') {
      const body = JSON.parse((await readRaw(req)) || '{}');
      const match = typeof body.match === 'string' ? body.match : '';
      if (match.length > 200) throw new ScenarioError('match must be at most 200 characters');
      let scenario;
      if (match === '') {
        if (body.name === undefined) throw new ScenarioError('scenario needs a name');
        scenario = { name: body.name, ...(body.keep === true ? { keep: true } : {}), ...scenarioParams(body.name, body) };
        state.pending = scenario;
      } else if (body.name === undefined) {
        state.matched = state.matched.filter((s) => s.match !== match);
        scenario = null;
      } else {
        scenario = { match, name: body.name, ...scenarioParams(body.name, body) };
        state.matched = [...state.matched.filter((s) => s.match !== match), scenario];
      }
      log(`scenario set: ${JSON.stringify(scenario)}`);
      return text(res, 200, { ok: true, scenario });
    }
    if (req.method === 'GET' && pathname === '/scenario') {
      return text(res, 200, { scenario: state.pending, matched: state.matched, requests: state.requests });
    }
    if (req.method === 'POST' && (pathname === '/v1/chat/completions' || pathname === '/chat/completions')) {
      return await handleChat(req, res, state, await readRaw(req));
    }
    text(res, 404, { error: { message: `no route for ${req.method} ${pathname}` } });
  } catch (err) {
    log(`request failed: ${String(err?.message ?? err)}`);
    if (res.headersSent) res.destroy();
    else text(res, err instanceof ScenarioError || err instanceof SyntaxError ? 400 : 500, { error: { message: String(err?.message ?? err) } });
  }
}

/** 起替身。port=0 时由系统分配(单测用)。close() 会掐掉所有还挂着的连接。 */
export async function startFakeProvider({ port = 5099, host = '127.0.0.1', log = () => {} } = {}) {
  const state = { pending: null, matched: [], requests: [], seq: 0 };
  const server = createServer((req, res) => { void handle(req, res, state, log); });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
  const url = `http://${host}:${server.address().port}`;
  const close = () => new Promise((resolve) => { server.closeAllConnections(); server.close(() => resolve()); });
  return { url, port: server.address().port, state, close };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const portArg = process.argv.slice(2).find((a) => a.startsWith('--port='));
  const port = portArg ? Number(portArg.slice(7)) : 5099;
  const log = (m) => console.log(`[fake-provider] ${new Date().toISOString()} ${m}`);
  const fp = await startFakeProvider({ port, log });
  console.log(`FAKE-PROVIDER listening on ${fp.url} pid=${process.pid}`);
  const stop = async () => { await fp.close(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
