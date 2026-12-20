/**
 * fake host 的模型服务状态与 hmharness 内核同形(WPROV1):
 *   GET /api/state 的 model = chat 路由选中的模型,路由没落在任何 Provider 上时是空串;保存 Provider 不设路由。
 * 测试钩子:POST /api/fake/reset(构造全新环境 / 恢复默认的两个 Provider)与 GET /api/fake/stats
 * (UIVERIFY 据此断言"没有收到 /api/task""有没有调 /api/model")。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { startFakeHost } from '../fake-host.ts';

interface State { model: string; chatProvider: string; providersDetail: Array<{ name: string; model: string; hasKey: boolean }> }
interface Stats { tasks: number; modelCalls: string[]; scenarios: string[] }

async function withHost(fn: (base: string) => Promise<void>): Promise<void> {
  const host = await startFakeHost({ token: 'tok-wprov1', quiet: true });
  try { await fn(`http://127.0.0.1:${host.port}`); } finally { await host.close(); }
}
const get = <T>(base: string, path: string): Promise<T> =>
  fetch(base + path, { headers: { 'x-hmh-key': 'tok-wprov1' } }).then((r) => r.json() as Promise<T>);
const post = (base: string, path: string, body: unknown): Promise<Response> =>
  fetch(base + path, { method: 'POST', headers: { 'x-hmh-key': 'tok-wprov1', 'content-type': 'application/json' }, body: JSON.stringify(body) });

test('fake host 模型服务:默认有两个 Provider,当前模型取自 chat 路由', async () => withHost(async (base) => {
  const st = await get<State>(base, '/api/state');
  assert.equal(st.model, 'fake-m');
  assert.equal(st.chatProvider, 'demo');
  assert.deepEqual(st.providersDetail.map((p) => p.name).sort(), ['demo', 'demo-vision']);
}));

test('fake host 模型服务:全新环境(没有任何 Provider)→ model 为空串、chatProvider 为空', async () => withHost(async (base) => {
  assert.equal((await post(base, '/api/fake/reset', { providers: 'none' })).status, 200);
  const st = await get<State>(base, '/api/state');
  assert.equal(st.model, '');
  assert.equal(st.chatProvider, '');
  assert.deepEqual(st.providersDetail, []);
}));

test('fake host 模型服务:保存 Provider 不设路由(model 仍为空);/api/model 选中后 model 才有值', async () => withHost(async (base) => {
  await post(base, '/api/fake/reset', { providers: 'none' });
  assert.equal((await post(base, '/api/providers', { name: 'deepseek', baseUrl: 'https://api.example.invalid/v1', model: 'deepseek-chat', apiKey: 'sk-test-0000' })).status, 200);
  const saved = await get<State>(base, '/api/state');
  assert.equal(saved.model, '', '保存不设路由');
  assert.deepEqual(saved.providersDetail.map((p) => p.name), ['deepseek']);

  const picked = await post(base, '/api/model', { name: 'deepseek' });
  assert.equal(picked.status, 200);
  assert.deepEqual(await picked.json(), { ok: true, model: 'deepseek-chat' });
  const routed = await get<State>(base, '/api/state');
  assert.equal(routed.model, 'deepseek-chat');
  assert.equal(routed.chatProvider, 'deepseek');
}));

/**
 * 保存 Provider 时与内核 saveProvider 同序地拒收(packages/kernel/src/config.ts:261-263;真实内核的路由
 * packages/web/src/routes/settings.ts 先查三样缺一,再交给它)。假内核不查这些的话,fake 模式的验收会放过
 * 内核收不下的名称(KEY1、KEY2 都是这样漏的)。每道拒绝各一条测试,红了一眼看出是哪一道。
 */
const REJECTED: ReadonlyArray<readonly [string, unknown, string]> = [
  ['one of the three is missing', { name: '', baseUrl: 'https://api.example.invalid/v1', model: 'm' }, 'name, baseUrl and model are required'],
  ['name with a dot', { name: 'my.local', baseUrl: 'https://api.example.invalid/v1', model: 'm' }, 'invalid provider name'],
  ['name with a space', { name: 'my local', baseUrl: 'https://api.example.invalid/v1', model: 'm' }, 'invalid provider name'],
  ['address with another scheme', { name: 'my_local', baseUrl: 'ftp://x/v1', model: 'm' }, 'baseUrl must start with http:// or https://'],
  ['address without a scheme', { name: 'my_local', baseUrl: 'x/v1', model: 'm' }, 'baseUrl must start with http:// or https://'],
  ['name and address both wrong: the name is reported first, as in the kernel', { name: 'my.local', baseUrl: 'ftp://x/v1', model: 'm' }, 'invalid provider name'],
];
for (const [label, body, message] of REJECTED) {
  test(`fake host 模型服务:保存被拒(400,与「缺一」同一种外壳,一行都不写进去)—— ${label}`, async () => withHost(async (base) => {
    await post(base, '/api/fake/reset', { providers: 'none' });
    const r = await post(base, '/api/providers', body);
    const shape = await r.json() as { code?: string; message?: string; retryable?: boolean };
    assert.deepEqual({ status: r.status, code: shape.code, message: shape.message, retryable: shape.retryable },
      { status: 400, code: 'SCHEMA_MISMATCH', message, retryable: false });
    assert.deepEqual((await get<State>(base, '/api/state')).providersDetail, [], '被拒的 Provider 不能写进去');
  }));
}

test('fake host 模型服务:名称与地址都合规的照旧 200;名称先去掉首尾空白再查规矩、按去掉之后的名字存(与内核的路由一样)', async () => withHost(async (base) => {
  await post(base, '/api/fake/reset', { providers: 'none' });
  const r = await post(base, '/api/providers', { name: '  my_local-1  ', baseUrl: 'http://127.0.0.1:5099/v1', model: 'local-chat', apiKey: 'local-test-6789' });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, name: 'my_local-1' });
  const st = await get<State>(base, '/api/state');
  assert.deepEqual((await get<State>(base, '/api/state')).providersDetail.map((p) => [p.name, p.model, p.hasKey]), [['my_local-1', 'local-chat', true]]);
}));

test('fake host 计数:/api/task 收到的任务数;/api/model 的每次调用(含被拒的)都记名;reset 归零', async () => withHost(async (base) => {
  assert.deepEqual(await get<Stats>(base, '/api/fake/stats'), { tasks: 0, modelCalls: [], scenarios: [] });
  assert.equal((await post(base, '/api/task', { text: 'hi', sessionId: 's1', mode: 'auto' })).status, 200);
  assert.equal((await post(base, '/api/task', { text: '', sessionId: 's1', mode: 'auto' })).status, 400, '空文本被拒');
  assert.equal((await post(base, '/api/model', { name: 'nope' })).status, 404, '未知 Provider 被拒');
  assert.equal((await post(base, '/api/model', { name: 'demo-vision' })).status, 200);
  // scenarios:每条收下的任务走的场景(没设定场景的记 default;被拒的空任务不记)
  assert.deepEqual(await get<Stats>(base, '/api/fake/stats'), { tasks: 1, modelCalls: ['nope', 'demo-vision'], scenarios: ['default'] });
  assert.equal((await post(base, '/api/fake/reset', { providers: 'none' })).status, 200);
  assert.deepEqual(await get<Stats>(base, '/api/fake/stats'), { tasks: 0, modelCalls: [], scenarios: [] });
}));

test('fake host 测试钩子:reset 回到默认的两个 Provider 与路由;钩子端点同样要 token', async () => withHost(async (base) => {
  await post(base, '/api/fake/reset', { providers: 'none' });
  assert.equal((await post(base, '/api/fake/reset', { providers: 'default' })).status, 200);
  const st = await get<State>(base, '/api/state');
  assert.equal(st.model, 'fake-m');
  assert.equal(st.chatProvider, 'demo');
  assert.deepEqual(st.providersDetail.map((p) => p.name).sort(), ['demo', 'demo-vision']);

  assert.equal((await fetch(`${base}/api/fake/stats`)).status, 401);
  assert.equal((await fetch(`${base}/api/fake/reset`, { method: 'POST' })).status, 401);
}));
