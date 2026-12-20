/**
 * KEY1 · 模型列表探测(probeModels / resolveKey)与假主机模式下的替身(fake-provider-probe)。
 * 只打 127.0.0.1 上现起的本地 HTTP 服务器,不连任何真实服务商;样例密钥运行时用不是凭据的零件拼。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { PROVIDER_PRESETS, type ProbeFn, type ProbeResult, type ProviderPreset } from '@hmh-desktop/contracts';
import { probeModels, resolveKey, type FetchLike } from '../provider-probe.ts';
import { fakeProbe, fakeProbeModels } from '../fake-provider-probe.ts';

const ZHIPU_KEY = '0'.repeat(32) + '.' + 'A'.repeat(16);
const KEY = 'test-' + 'k'.repeat(24);
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

interface Seen { method: string | undefined; url: string | undefined; auth: string | undefined; accept: string | undefined }
type Handler = (req: IncomingMessage, res: ServerResponse) => void;

/** 起一个只听 127.0.0.1 的本地服务器;seen 记下每个请求的方法 / 路径 / 请求头。 */
async function withServer(handler: Handler, fn: (base: string, seen: () => Seen[]) => Promise<void>): Promise<void> {
  const seen: Seen[] = [];
  const server = createServer((req, res) => {
    seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, accept: req.headers.accept });
    handler(req, res);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const { port } = server.address() as AddressInfo;
  try { await fn(`http://127.0.0.1:${port}`, () => seen); } finally {
    server.closeAllConnections();
    await new Promise<void>((r) => server.close(() => r()));
  }
}
const reply = (status: number, body: string): Handler => (_req, res) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(body); };

/** 表驱动:每个用例 = 路由怎么答 + 期望结果。 */
const CASES: ReadonlyArray<readonly [string, Handler, ProbeResult]> = [
  ['200 + {data:[{id}]} → ok with the list', reply(200, '{"data":[{"id":"a"},{"id":"b"}]}'), { ok: true, models: ['a', 'b'] }],
  ['200 + an empty list → ok with []', reply(200, '{"data":[]}'), { ok: true, models: [] }],
  ['401 → auth', reply(401, '{"error":"bad key"}'), { ok: false, status: 401, reason: 'auth' }],
  ['403 → auth', reply(403, '{}'), { ok: false, status: 403, reason: 'auth' }],
  ['500 → http', reply(500, 'oops'), { ok: false, status: 500, reason: 'http' }],
  ['404 → http', reply(404, '{"error":"no route"}'), { ok: false, status: 404, reason: 'http' }],
  ['200 + HTML → shape', reply(200, '<!doctype html><html><body>Sign in</body></html>'), { ok: false, status: 200, reason: 'shape' }],
  ['200 + an unrelated object → shape', reply(200, '{"object":"list","items":[]}'), { ok: false, status: 200, reason: 'shape' }],
  ['server drops the connection → network', (req) => { req.socket.destroy(); }, { ok: false, reason: 'network' }],
];
for (const [name, handler, want] of CASES) {
  test(`probeModels: ${name}`, async () => withServer(handler, async (base) => {
    assert.deepEqual(await probeModels(fetch, `${base}/v1`, KEY, { timeoutMs: 3_000 }), want);
  }));
}
test('probeModels: a server that never answers → timeout', async () => withServer(() => { /* never answers */ }, async (base) => {
  assert.deepEqual(await probeModels(fetch, `${base}/v1`, KEY, { timeoutMs: 200 }), { ok: false, reason: 'timeout' });
}));
test('probeModels: a fetch that throws or rejects → network, never an exception', async () => {
  const throwing: FetchLike = () => { throw new Error('boom'); };
  const rejecting: FetchLike = () => Promise.reject(new Error('boom'));
  assert.deepEqual(await probeModels(throwing, 'https://example.invalid/v1', KEY), { ok: false, reason: 'network' });
  assert.deepEqual(await probeModels(rejecting, 'https://example.invalid/v1', KEY), { ok: false, reason: 'network' });
});
test('probeModels: a body over the size limit → shape', async () => withServer(reply(200, `{"data":[{"id":"${'x'.repeat(4_100_000)}"}]}`), async (base) => {
  assert.deepEqual(await probeModels(fetch, `${base}/v1`, KEY, { timeoutMs: 20_000 }), { ok: false, status: 200, reason: 'shape' });
}));

test('probeModels: a redirect is not followed (the key only ever goes to the one approved address)', async () => withServer((req, res) => {
  if (req.url === '/v1/models') { res.writeHead(302, { location: '/v1/elsewhere' }); res.end(); return; }
  reply(200, '{"data":[{"id":"should-not-be-reached"}]}')(req, res);
}, async (base, seen) => {
  assert.deepEqual(await probeModels(fetch, `${base}/v1`, KEY), { ok: false, reason: 'network' });
  assert.deepEqual(seen().map((s) => s.url), ['/v1/models']);
}));

/* ---- 请求本身 ---- */
test('probeModels: sends Authorization: Bearer <key> and Accept: application/json; the path follows the base address', async () => withServer(reply(200, '{"data":[{"id":"m"}]}'), async (base, seen) => {
  assert.equal((await probeModels(fetch, `${base}/v1`, KEY)).ok, true);
  assert.equal((await probeModels(fetch, `${base}/api/v4`, KEY)).ok, true);
  assert.deepEqual(seen().map((s) => s.method), ['GET', 'GET']);
  assert.deepEqual(seen().map((s) => s.url), ['/v1/models', '/api/v4/models']);
  assert.deepEqual(seen().map((s) => s.auth), [`Bearer ${KEY}`, `Bearer ${KEY}`]);
  assert.deepEqual(seen().map((s) => s.accept), ['application/json', 'application/json']);
}));

/* ---- 10. 密钥不出现在任何结果里;不许的地址一次都不探测 ---- */
const FAILURES: ReadonlyArray<Extract<ProbeResult, { ok: false }>> = [
  { ok: false, status: 401, reason: 'auth' }, { ok: false, status: 403, reason: 'auth' }, { ok: false, status: 500, reason: 'http' },
  { ok: false, status: 404, reason: 'http' }, { ok: false, reason: 'network' }, { ok: false, reason: 'timeout' }, { ok: false, status: 200, reason: 'shape' },
];
test('probeModels: no failure result carries the key', async () => {
  const secret = 'sk-' + 's3cret'.repeat(6);
  for (const want of FAILURES) {
    const handler: Handler = want.reason === 'network' ? (req) => { req.socket.destroy(); } : reply(want.status ?? 500, `<pre>${secret}</pre>`);
    await withServer(handler, async (base) => {
      const got = await probeModels(fetch, `${base}/v1`, secret, { timeoutMs: want.reason === 'timeout' ? 150 : 3_000 });
      assert.equal(got.ok, false);
      assert.equal(JSON.stringify(got).includes(secret), false, `${want.reason}: result leaks the key`);
    });
  }
});
test('resolveKey: never probes an address the key may not be sent to', async () => {
  let calls = 0;
  const probe: ProbeFn = async () => { calls += 1; return { ok: true, models: ['x'] }; };
  const unsafe: readonly ProviderPreset[] = [
    { ...PROVIDER_PRESETS[0]!, baseUrl: 'http://api.example.invalid/v1' },
    { ...PROVIDER_PRESETS[1]!, baseUrl: 'file:///C:/models.json' },
  ];
  const out = await resolveKey(probe, unsafe, { key: ZHIPU_KEY, pickedId: null });
  assert.equal(calls, 0);
  assert.deepEqual(out, { id: null, models: [], result: null, results: [] });
  const picked = await resolveKey(probe, unsafe, { key: ZHIPU_KEY, pickedId: 'zhipu' });
  assert.equal(calls, 0);
  assert.equal(picked.result, null);
});

/* ---- 11. 识别流程 ---- */
const byAddress = (answers: Readonly<Record<string, ProbeResult | (() => ProbeResult | Promise<ProbeResult>)>>): ProbeFn & { calls: string[] } => {
  const calls: string[] = [];
  const fn = async (baseUrl: string): Promise<ProbeResult> => {
    calls.push(baseUrl);
    const answer = answers[baseUrl];
    if (answer === undefined) return { ok: false, reason: 'network' };
    return typeof answer === 'function' ? answer() : answer;
  };
  return Object.assign(fn, { calls });
};
const CODING = 'https://open.bigmodel.cn/api/coding/paas/v4';
const STANDARD = 'https://open.bigmodel.cn/api/paas/v4';
const AUTH: ProbeResult = { ok: false, status: 401, reason: 'auth' };

test('resolveKey: coding plan accepts, standard rejects → zhipu-coding', async () => {
  const probe = byAddress({ [CODING]: { ok: true, models: ['glm-5.4'] }, [STANDARD]: AUTH });
  const out = await resolveKey(probe, PROVIDER_PRESETS, { key: ZHIPU_KEY, pickedId: null });
  assert.equal(out.id, 'zhipu-coding');
  assert.deepEqual(out.models, ['glm-5.4']);
  assert.deepEqual(probe.calls.sort(), [CODING, STANDARD].sort());
});
test('resolveKey: both zhipu addresses accept → zhipu-coding (the coding plan is tried first so plan keys are not billed per use)', async () => {
  const probe = byAddress({ [CODING]: { ok: true, models: ['glm-a'] }, [STANDARD]: { ok: true, models: ['glm-b'] } });
  const out = await resolveKey(probe, PROVIDER_PRESETS, { key: ZHIPU_KEY, pickedId: null });
  assert.equal(out.id, 'zhipu-coding');
  assert.deepEqual(out.models, ['glm-a']);
});
test('resolveKey: coding plan rejects, standard accepts → zhipu', async () => {
  const probe = byAddress({ [CODING]: AUTH, [STANDARD]: { ok: true, models: ['glm-b', 'embedding-3'] } });
  const out = await resolveKey(probe, PROVIDER_PRESETS, { key: ZHIPU_KEY, pickedId: null });
  assert.equal(out.id, 'zhipu');
  assert.deepEqual(out.models, ['glm-b']);
});
test('resolveKey: both reject → nothing selected and the result is auth', async () => {
  const probe = byAddress({ [CODING]: AUTH, [STANDARD]: { ok: false, status: 403, reason: 'auth' } });
  const out = await resolveKey(probe, PROVIDER_PRESETS, { key: ZHIPU_KEY, pickedId: null });
  assert.equal(out.id, null);
  assert.deepEqual(out.models, []);
  assert.deepEqual(out.result, AUTH);
  assert.deepEqual(out.results.map((r) => r.id), ['zhipu-coding', 'zhipu']);
});
test('resolveKey: a provider picked by hand is the only one probed', async () => {
  const probe = byAddress({});
  const out = await resolveKey(probe, PROVIDER_PRESETS, { key: ZHIPU_KEY, pickedId: 'kimi' });
  assert.deepEqual(probe.calls, ['https://api.moonshot.cn/v1']);
  assert.equal(out.id, null);
  assert.deepEqual(out.result, { ok: false, reason: 'network' });
});
test('resolveKey: a key with no recognizable shape probes nothing', async () => {
  const probe = byAddress({});
  const out = await resolveKey(probe, PROVIDER_PRESETS, { key: 'not-a-key-shape', pickedId: null });
  assert.deepEqual(probe.calls, []);
  assert.equal(out.result, null);
});
test('resolveKey: candidates are probed in parallel, not one after another', async () => {
  let inFlight = 0;
  let peak = 0;
  const slow: ProbeFn = async () => { inFlight += 1; peak = Math.max(peak, inFlight); await sleep(250); inFlight -= 1; return { ok: true, models: ['x'] }; };
  const started = Date.now();
  const out = await resolveKey(slow, PROVIDER_PRESETS, { key: ZHIPU_KEY, pickedId: null });
  const elapsed = Date.now() - started;
  assert.equal(peak, 2, 'both candidates were in flight at the same time');
  assert.ok(elapsed < 450, `took ${elapsed}ms; one after the other would take at least 500ms`);
  assert.deepEqual(out.results.map((r) => r.id), ['zhipu-coding', 'zhipu']);
});

/* ---- 12. 替身的四条剧本 ---- */
test('fake probe: demo-ok- answers a small fake list for preset addresses', async () => {
  const noFetch: FetchLike = () => { throw new Error('must not fetch'); };
  const out = await resolveKey(fakeProbe(noFetch), PROVIDER_PRESETS, { key: 'demo-ok-' + ZHIPU_KEY, pickedId: null });
  assert.equal(out.id, 'zhipu-coding');
  assert.deepEqual(out.models, ['demo-glm-1', 'demo-glm-2']);
  const each = await Promise.all(PROVIDER_PRESETS.map((p) => fakeProbeModels(noFetch, p.baseUrl, 'demo-ok-x')));
  for (const r of each) { assert.equal(r.ok, true); assert.equal(r.models.length, 3); assert.equal(r.models.at(-1), 'demo-embedding'); }
  assert.deepEqual(await fakeProbeModels(noFetch, 'https://example.invalid/v1', 'demo-ok-x'), { ok: true, models: ['demo-model'] });
});
test('fake probe: demo-auth- → auth', async () => {
  const noFetch: FetchLike = () => { throw new Error('must not fetch'); };
  assert.deepEqual(await fakeProbeModels(noFetch, CODING, 'demo-auth-x'), { ok: false, status: 401, reason: 'auth' });
});
test('fake probe: demo-down- → network', async () => {
  const noFetch: FetchLike = () => { throw new Error('must not fetch'); };
  assert.deepEqual(await fakeProbeModels(noFetch, CODING, 'demo-down-x'), { ok: false, reason: 'network' });
});
test('fake probe: any other key on a loopback address goes through the real probeModels', async () => withServer(reply(200, '{"data":[{"id":"local-chat"},{"id":"local-embedding"}]}'), async (base, seen) => {
  assert.deepEqual(await fakeProbeModels(fetch, `${base}/v1`, 'a-plain-local-key'), { ok: true, models: ['local-chat', 'local-embedding'] });
  assert.equal(seen()[0]?.auth, 'Bearer a-plain-local-key');
}));
test('fake probe: any other key anywhere else → network, and nothing is fetched', async () => {
  let fetched = 0;
  const spy: FetchLike = async () => { fetched += 1; return new Response('{}'); };
  for (const base of ['https://api.deepseek.com/v1', 'http://192.168.1.5:8000/v1', 'http://127.0.0.2/v1', 'not a url']) {
    assert.deepEqual(await fakeProbeModels(spy, base, 'a-plain-key'), { ok: false, reason: 'network' }, base);
  }
  assert.equal(fetched, 0);
});
