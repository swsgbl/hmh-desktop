/**
 * 替身模型服务(scripts/dev/fake-provider.mjs)单测 —— 每个场景的原始响应逐字节核对。
 * 每条用例各起一个替身(回环、系统分配端口),跑完关掉;默认时长只用参数覆盖成很小的值来验证顺序,
 * 默认值本身(DEFAULTS)单独断言,不在用例里干等。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULTS, SCENARIOS, answerFrames, startFakeProvider } from '../dev/fake-provider.mjs';

/** 一帧 SSE 的字面模板:字段名、顺序、空格都钉在这里,不引用被测代码。 */
const F = (n, model, delta, finish = 'null') =>
  `data: {"id":"chatcmpl-fake-${n}","object":"chat.completion.chunk","created":1700000000,"model":"${model}","choices":[{"index":0,"delta":${delta},"finish_reason":${finish}}]}\n\n`;
const USAGE = (n) => `data: {"id":"chatcmpl-fake-${n}","object":"chat.completion.chunk","created":1700000000,"model":"fake","choices":[],"usage":{"prompt_tokens":12,"completion_tokens":8,"total_tokens":20}}\n\n`;
const DONE = 'data: [DONE]\n\n';
const ROLE = '{"role":"assistant","content":""}';

async function withProvider(fn) {
  const fp = await startFakeProvider({ port: 0 });
  try { return await fn(fp); } finally { await fp.close(); }
}

const setScenario = (url, body) => fetch(`${url}/scenario`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const chat = (url, body = { model: 'm', stream: true, messages: [] }) => fetch(`${url}/v1/chat/completions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('只听回环:替身不校验密钥,监听地址必须是 127.0.0.1(改成 0.0.0.0 就是把一个开放的接口暴露到局域网)', () => withProvider(async ({ url }) => {
  // 必须在地址上断言:Windows 上 fetch('http://0.0.0.0:<端口>') 也能连通,只看请求成不成功抓不到
  assert.equal(new URL(url).hostname, '127.0.0.1');
}));

test('ok(默认):流式回答的原始帧逐字节相符,以 [DONE] 收尾', () => withProvider(async ({ url }) => {
  const res = await chat(url);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^text\/event-stream/);
  assert.equal(await res.text(),
    F(1, 'm', ROLE)
    + F(1, 'm', '{"content":"This "}')
    + F(1, 'm', '{"content":"is "}')
    + F(1, 'm', '{"content":"the fake "}')
    + F(1, 'm', '{"content":"provider answering. "}')
    + F(1, 'm', '{}', '"stop"')
    + USAGE(1)
    + DONE);
}));

test('slow:默认 8 秒后才出第一片;覆盖成 250ms 时第一片确实晚于 250ms', () => withProvider(async ({ url }) => {
  assert.equal(DEFAULTS.slow.firstChunkMs, 8_000);
  assert.equal((await setScenario(url, { name: 'slow', firstChunkMs: 250, chunkMs: 0 })).status, 200);
  const t0 = Date.now();
  const res = await chat(url);
  const body = await res.text();
  const firstByteAfterMs = Date.now() - t0;
  assert.ok(firstByteAfterMs >= 250, `first byte came after ${firstByteAfterMs}ms`);
  assert.equal(body,
    F(1, 'm', ROLE)
    + F(1, 'm', '{"content":"This "}')
    + F(1, 'm', '{"content":"is "}')
    + F(1, 'm', '{"content":"the fake "}')
    + F(1, 'm', '{}', '"stop"')
    + USAGE(1)
    + DONE);
}));

test('reasoning:先发 reasoning_content 的增量,再发正文', () => withProvider(async ({ url }) => {
  assert.equal((await setScenario(url, { name: 'reasoning', reasoningLines: 2, chunkMs: 0 })).status, 200);
  const res = await chat(url);
  assert.equal(await res.text(),
    F(1, 'm', ROLE)
    + F(1, 'm', '{"reasoning_content":"The user sent a message. "}')
    + F(1, 'm', '{"reasoning_content":"I should answer briefly. "}')
    + F(1, 'm', '{"content":"This "}')
    + F(1, 'm', '{"content":"is "}')
    + F(1, 'm', '{"content":"the fake "}')
    + F(1, 'm', '{}', '"stop"')
    + USAGE(1)
    + DONE);
  // 默认 6 行思考都在,而且全部排在正文之前;没有任何一帧同时带思考和正文
  assert.equal(DEFAULTS.reasoning.reasoningLines, 6);
  const deltas = answerFrames(7, 'x', { chunks: 3, reasoningLines: 6 })
    .filter((f) => f.startsWith('data: {')).flatMap((f) => JSON.parse(f.slice(6)).choices.map((c) => c.delta));
  assert.deepEqual(deltas.map((d) => d.reasoning_content ?? d.content ?? '').join(''),
    'The user sent a message. I should answer briefly. Nothing here needs a tool. I will keep the reply short. The answer is ready. Sending it now. This is the fake ');
  assert.ok(deltas.every((d) => !('reasoning_content' in d) || !('content' in d)), 'no frame carries both');
}));

test('rate-limited:HTTP 429,OpenAI 形状的错误体,不带 Retry-After(内核会照它提前重试)', () => withProvider(async ({ url }) => {
  assert.equal((await setScenario(url, { name: 'rate-limited', keep: true })).status, 200);
  const res = await chat(url);
  assert.equal(res.status, 429);
  assert.equal(res.headers.get('retry-after'), null);
  assert.equal(await res.text(),
    '{"error":{"message":"Rate limit reached for m on requests per min (RPM): Limit 60, Used 60, Requested 1.","type":"requests","param":null,"code":"rate_limit_exceeded"}}');
}));

test('cut:发到一半把连接掐断 —— 客户端读到半截正文后以 terminated 失败,没有收尾片也没有 [DONE]', () => withProvider(async ({ url }) => {
  assert.equal((await setScenario(url, { name: 'cut', chunksBeforeCut: 2, chunkMs: 30, keep: true })).status, 200);
  const res = await chat(url);
  assert.equal(res.status, 200);
  let got = '';
  await assert.rejects(async () => {
    const dec = new TextDecoder();
    for await (const part of res.body) got += dec.decode(part, { stream: true });
  }, /terminated/);
  assert.equal(got, F(1, 'm', ROLE) + F(1, 'm', '{"content":"This "}') + F(1, 'm', '{"content":"is "}'));
}));

test('idle:发一片后不再发;默认静默时长长过内核的 180 秒空闲守卫', { timeout: 30_000 }, () => withProvider(async ({ url }) => {
  assert.ok(DEFAULTS.idle.idleMs > 180_000, `idle default ${DEFAULTS.idle.idleMs}ms must outlast the kernel idle guard`);
  assert.equal((await setScenario(url, { name: 'idle', idleMs: 1500, chunkMs: 0 })).status, 200);
  const t0 = Date.now();
  const res = await chat(url);
  const dec = new TextDecoder();
  const reader = res.body.getReader();
  const first = F(1, 'm', ROLE) + F(1, 'm', '{"content":"This "}');
  let got = '';
  while (got.length < first.length) {
    const { done, value } = await reader.read();
    assert.ok(!done, 'stream ended before the first piece');
    got += dec.decode(value, { stream: true });
  }
  const firstAt = Date.now() - t0;
  assert.equal(got, first);
  assert.ok(firstAt < 1000, `first piece arrived after ${firstAt}ms`);
  const rest = [];
  for (;;) {
    const { done, value: v } = await reader.read();
    if (done) break;
    rest.push(dec.decode(v, { stream: true }));
  }
  assert.ok(Date.now() - t0 >= 1500, 'the stream stayed open for the whole idle window');
  assert.equal(rest.join(''), '', 'nothing else was sent, not even [DONE]');
}));

test('场景只管下一条请求;keep:true 时一直沿用', () => withProvider(async ({ url }) => {
  await setScenario(url, { name: 'rate-limited' });
  assert.equal((await chat(url)).status, 429);
  const second = await chat(url);
  assert.equal(second.status, 200, 'consumed by the first request');
  assert.equal(await second.text(), F(2, 'm', ROLE) + F(2, 'm', '{"content":"This "}') + F(2, 'm', '{"content":"is "}') + F(2, 'm', '{"content":"the fake "}') + F(2, 'm', '{"content":"provider answering. "}') + F(2, 'm', '{}', '"stop"') + USAGE(2) + DONE);
  await setScenario(url, { name: 'rate-limited', keep: true });
  assert.equal((await chat(url)).status, 429);
  assert.equal((await chat(url)).status, 429);
  assert.equal((await chat(url)).status, 429);
  const log = await (await fetch(`${url}/scenario`)).json();
  assert.deepEqual(log.requests.map((r) => [r.scenario, r.outcome]),
    [['rate-limited', 'rate-limited'], ['ok', 'completed'], ['rate-limited', 'rate-limited'], ['rate-limited', 'rate-limited'], ['rate-limited', 'rate-limited']]);
}));

test('非流式请求返回 JSON 完成体', () => withProvider(async ({ url }) => {
  const res = await chat(url, { model: 'm', stream: false, messages: [] });
  assert.equal(res.status, 200);
  assert.equal(await res.text(),
    '{"id":"chatcmpl-fake-1","object":"chat.completion","created":1700000000,"model":"m","choices":[{"index":0,"message":{"role":"assistant","content":"This is the fake provider answering. "},"finish_reason":"stop"}],"usage":{"prompt_tokens":12,"completion_tokens":8,"total_tokens":20}}');
}));

test('场景名、参数名、参数值不合法都回 400,不会悄悄按别的场景走', () => withProvider(async ({ url }) => {
  assert.equal((await setScenario(url, { name: 'explode' })).status, 400);
  assert.equal((await setScenario(url, { name: 'ok', bogus: 1 })).status, 400);
  assert.equal((await setScenario(url, { name: 'slow', firstChunkMs: -1 })).status, 400);
  assert.equal((await setScenario(url, { name: 'slow', firstChunkMs: 1.5 })).status, 400);
  assert.equal((await setScenario(url, { name: 'idle', idleMs: 1_000_000 })).status, 400);
  assert.equal((await chat(url)).status, 200, 'a rejected scenario leaves the default in place');
  assert.equal((await fetch(`${url}/nope`)).status, 404);
  assert.deepEqual([...SCENARIOS], ['ok', 'slow', 'reasoning', 'rate-limited', 'cut', 'idle', 'unauthorized', 'server-error']);
}));

test('请求体超过 8_000_000 字节 → 400 request body too large', { timeout: 60_000 }, () => withProvider(async ({ url }) => {
  const res = await chat(url, { model: 'm', stream: true, messages: [{ role: 'user', content: 'x'.repeat(8_000_000) }] });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error.message, /request body too large/);
}));

test('unauthorized / server-error:401 与 500 的原始错误体(都不带 Retry-After)', () => withProvider(async ({ url }) => {
  await setScenario(url, { name: 'unauthorized', keep: true });
  const a = await chat(url);
  assert.equal(a.status, 401);
  assert.equal(a.headers.get('retry-after'), null);
  assert.equal(await a.text(),
    '{"error":{"message":"Incorrect API key provided for m. You can find your API key at https://platform.example.com/account/api-keys.","type":"invalid_request_error","param":null,"code":"invalid_api_key"}}');
  await setScenario(url, { name: 'server-error', keep: true });
  const b = await chat(url);
  assert.equal(b.status, 500);
  assert.equal(b.headers.get('retry-after'), null);
  assert.equal(await b.text(),
    '{"error":{"message":"The server had an error while processing your request. Sorry about that!","type":"server_error","param":null,"code":null}}');
}));

test('match:按请求体里的标记常设场景;一次命中多个时最靠后的算;撤掉后回落到默认', () => withProvider(async ({ url }) => {
  const say = (content) => chat(url, { model: 'm', stream: true, messages: [{ role: 'user', content }] });
  await setScenario(url, { name: 'rate-limited', match: 'MARK-A' });
  await setScenario(url, { name: 'unauthorized', match: 'MARK-B' });
  assert.equal((await say('MARK-A hello')).status, 429);
  assert.equal((await say('MARK-B hello')).status, 401);
  assert.equal((await say('earlier turn MARK-A, newest turn MARK-B')).status, 401, 'the latest marker in the body wins');
  assert.equal((await say('earlier turn MARK-B, newest turn MARK-A')).status, 429, 'the latest marker in the body wins');
  assert.equal((await say('no marker at all')).status, 200, 'unmatched requests keep the default');
  await setScenario(url, { match: 'MARK-A' });
  assert.equal((await say('MARK-A hello')).status, 200, 'scenario for MARK-A was removed');
  assert.equal((await setScenario(url, { keep: true })).status, 400, 'without match a name is required');
  assert.equal((await setScenario(url, { match: 'x'.repeat(201), name: 'ok' })).status, 400);
  const log = await (await fetch(`${url}/scenario`)).json();
  assert.deepEqual(log.matched.map((s) => [s.match, s.name]), [['MARK-B', 'unauthorized']]);
}));
