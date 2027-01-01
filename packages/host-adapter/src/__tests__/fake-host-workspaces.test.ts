/**
 * fake host 的工作区与目录浏览(POL2):
 *   - 测试钩子 POST /api/fake/reset 多认一个 workspaces:给定的一组(播种,验收用)/ 'default'(回到默认的那一个);
 *     不带这个字段时行为一个字不变(答复里也不多出字段);
 *   - 目录浏览与内核同形的两处:非根目录带上级目录(工作区根上「上级」钮能往上走)、列不了的目录回 404(工作区的目录已经不在了)。
 * POL3(工作区可以移除):
 *   - POST /api/workspaces/delete { id } 与内核同形:成了回 { ok, current, items }(移除后的列表);两条拒删的先后与原文同内核;
 *     列表里没有的 id 内核也回 200、列表原样;
 *   - 测试钩子 POST /api/fake/workspaces { items: [...] | 'default', current } 只换工作区列表(Provider、路由、计数都不动)。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { startFakeHost } from '../fake-host.ts';

type Ws = { id: string; name: string; path: string };
type WsList = { current: string; items: Ws[] };

async function withHost(fn: (base: string) => Promise<void>): Promise<void> {
  const host = await startFakeHost({ token: 'tok-pol2', quiet: true });
  try { await fn(`http://127.0.0.1:${host.port}`); } finally { await host.close(); }
}
const get = <T>(base: string, path: string): Promise<T> =>
  fetch(base + path, { headers: { 'x-hmh-key': 'tok-pol2' } }).then((r) => r.json() as Promise<T>);
const post = (base: string, path: string, body: unknown): Promise<Response> =>
  fetch(base + path, { method: 'POST', headers: { 'x-hmh-key': 'tok-pol2', 'content-type': 'application/json' }, body: JSON.stringify(body) });
const SEED = [{ name: 'alpha-notes', path: 'C:\\deep\\alpha\\alpha-notes' }, { name: 'beta-tools', path: 'C:\\deep\\beta\\beta-tools' }];

test('reset: 不带 workspaces 时答复与以前一样(没有 workspaces 字段),列表不动', async () => withHost(async (base) => {
  await post(base, '/api/fake/reset', { providers: 'none' });
  const reply = await (await post(base, '/api/fake/reset', { providers: 'default' })).json() as Record<string, unknown>;
  assert.deepEqual(Object.keys(reply).sort(), ['chatProvider', 'model', 'ok']);
  const list = await get<WsList>(base, '/api/workspaces');
  assert.deepEqual(list.items.map((w) => [w.name, w.path]), [['demo-workspace', 'C:\\demo']]);
  assert.equal(list.current, 'ws-demo');
}));

test('reset: workspaces 给一组 → 列表换成这一组,当前是第一个;答复里带着列表', async () => withHost(async (base) => {
  const res = await post(base, '/api/fake/reset', { providers: 'default', workspaces: SEED });
  assert.equal(res.status, 200);
  const reply = await res.json() as { workspaces: WsList };
  assert.deepEqual(reply.workspaces.items.map((w) => [w.name, w.path]), [['alpha-notes', 'C:\\deep\\alpha\\alpha-notes'], ['beta-tools', 'C:\\deep\\beta\\beta-tools']]);
  assert.equal(reply.workspaces.current, reply.workspaces.items[0]!.id);
  const list = await get<WsList>(base, '/api/workspaces');
  assert.deepEqual(list, reply.workspaces, 'GET /api/workspaces 看到的是同一份');
}));

test('reset: current 指名哪一个当当前工作区', async () => withHost(async (base) => {
  const reply = await (await post(base, '/api/fake/reset', { workspaces: SEED, current: 'beta-tools' })).json() as { workspaces: WsList };
  assert.equal(reply.workspaces.items.find((w) => w.id === reply.workspaces.current)?.name, 'beta-tools');
}));

test("reset: workspaces = 'default' → 回到默认的那一个(当前也是)", async () => withHost(async (base) => {
  await post(base, '/api/fake/reset', { workspaces: SEED });
  assert.equal((await post(base, '/api/fake/reset', { workspaces: 'default' })).status, 200);
  const list = await get<WsList>(base, '/api/workspaces');
  assert.deepEqual(list, { current: 'ws-demo', items: [{ id: 'ws-demo', name: 'demo-workspace', path: 'C:\\demo' }] });
}));

test('reset: workspaces 给得不对 → 400,列表与 Provider 都不动', async () => withHost(async (base) => {
  for (const bad of [[], 'nope', [{ name: 'x' }], [{ path: 'C:\\x' }], [{ name: '', path: 'C:\\x' }], ['x']]) {
    const res = await post(base, '/api/fake/reset', { providers: 'none', workspaces: bad });
    assert.equal(res.status, 400, JSON.stringify(bad));
    assert.equal((await get<{ code?: string }>(base, '/api/workspaces')).code, undefined);
  }
  const list = await get<WsList>(base, '/api/workspaces');
  assert.deepEqual(list.items.map((w) => w.name), ['demo-workspace']);
  const st = await get<{ providersDetail: unknown[] }>(base, '/api/state');
  assert.equal(st.providersDetail.length, 2, 'Provider 也没被重置');
}));

test('reset: 带 workspaces 时 Provider 照旧跟着 providers 字段走', async () => withHost(async (base) => {
  await post(base, '/api/fake/reset', { providers: 'none', workspaces: SEED });
  const st = await get<{ providersDetail: unknown[]; model: string }>(base, '/api/state');
  assert.deepEqual(st.providersDetail, []);
  assert.equal(st.model, '');
}));

test('播种之后添加 / 切换工作区照常工作', async () => withHost(async (base) => {
  await post(base, '/api/fake/reset', { workspaces: SEED });
  const add = await (await post(base, '/api/workspaces', { name: 'gamma', path: 'C:\\deep\\gamma' })).json() as { ok: boolean; items: Ws[] };
  assert.equal(add.ok, true);
  assert.deepEqual(add.items.map((w) => w.name), ['alpha-notes', 'beta-tools', 'gamma']);
  const use = await (await post(base, '/api/workspaces/use', { id: add.items[2]!.id })).json() as { ok: boolean; current: string };
  assert.equal(use.current, add.items[2]!.id);
}));

test('目录浏览: 工作区根带上级目录(与内核同形:盘符根的上级才是空)', async () => withHost(async (base) => {
  const demo = await get<{ path: string; parent: string }>(base, `/api/fs?files=1&path=${encodeURIComponent('C:\\demo')}`);
  assert.equal(demo.path, 'C:\\demo');
  assert.equal(demo.parent, 'C:\\');
  const drive = await get<{ parent: string }>(base, `/api/fs?files=1&path=${encodeURIComponent('C:\\')}`);
  assert.equal(drive.parent, '', '盘符根没有上级');
  const sub = await get<{ parent: string }>(base, `/api/fs?files=1&path=${encodeURIComponent('C:\\deep\\alpha\\alpha-notes')}`);
  assert.equal(sub.parent, 'C:\\deep\\alpha');
}));

test('目录浏览: 根列表(空路径)没有上级', async () => withHost(async (base) => {
  const root = await get<{ path: string; parent: string }>(base, '/api/fs?files=1');
  assert.equal(root.path, '');
  assert.equal(root.parent, '');
}));

test('目录浏览: C:\\gone\\… 当作不存在的目录 → 404(与内核同形),没有 dirs', async () => withHost(async (base) => {
  const res = await fetch(base + `/api/fs?files=1&path=${encodeURIComponent('C:\\gone\\missing-ws')}`, { headers: { 'x-hmh-key': 'tok-pol2' } });
  assert.equal(res.status, 404);
  const body = await res.json() as { code?: string; message?: string; dirs?: unknown };
  assert.equal(body.code, 'SCHEMA_MISMATCH', '假主机的错误外壳(code + message)');
  assert.equal(typeof body.message, 'string');
  assert.match(body.message ?? '', /not found/);
  assert.equal(body.dirs, undefined);
}));

/* ---------- POL3:工作区可以移除 ---------- */

test('添加: 已注册过的路径 → 409,原文同内核(workspace already registered),列表不动', async () => withHost(async (base) => {
  await post(base, '/api/fake/reset', { workspaces: SEED });
  const res = await post(base, '/api/workspaces', { name: 'alpha-notes', path: 'C:\\deep\\alpha\\alpha-notes' });
  assert.equal(res.status, 409);
  const body = await res.json() as { code?: string; message?: string };
  assert.equal(body.message, 'workspace already registered');
  const list = await get<WsList>(base, '/api/workspaces');
  assert.deepEqual(list.items.map((w) => w.name), ['alpha-notes', 'beta-tools']);
}));

test('删除: 成功 → 200 { ok, current, items },列表里不再有它,当前工作区不变', async () => withHost(async (base) => {
  await post(base, '/api/fake/reset', { workspaces: SEED, current: 'beta-tools' });
  const before = await get<WsList>(base, '/api/workspaces');
  const target = before.items.find((w) => w.name === 'alpha-notes')!;
  const res = await post(base, '/api/workspaces/delete', { id: target.id });
  assert.equal(res.status, 200);
  const reply = await res.json() as { ok: boolean; current: string; items: Ws[] };
  assert.equal(reply.ok, true);
  assert.deepEqual(reply.items.map((w) => w.name), ['beta-tools'], '回执里是移除后的列表');
  assert.equal(reply.current, before.current, '当前工作区不变');
  const after = await get<WsList>(base, '/api/workspaces');
  assert.deepEqual(after, { current: reply.current, items: reply.items }, 'GET 看到的是同一份');
}));

test('删除: 当前工作区 → 400,原文同内核(cannot delete the active workspace),列表不动', async () => withHost(async (base) => {
  await post(base, '/api/fake/reset', { workspaces: SEED, current: 'beta-tools' });
  const before = await get<WsList>(base, '/api/workspaces');
  const res = await post(base, '/api/workspaces/delete', { id: before.current });
  assert.equal(res.status, 400);
  assert.equal(((await res.json()) as { message?: string }).message, 'cannot delete the active workspace');
  assert.deepEqual(await get<WsList>(base, '/api/workspaces'), before);
}));

test('删除: 只剩一个工作区 → 400,原文同内核(at least one workspace must remain;它也就是当前工作区 —— 内核先查「最后一个」)', async () => withHost(async (base) => {
  await post(base, '/api/fake/reset', { workspaces: [{ name: 'only-one', path: 'C:\\only' }] });
  const before = await get<WsList>(base, '/api/workspaces');
  assert.equal(before.items.length, 1);
  assert.equal(before.current, before.items[0]!.id);
  const res = await post(base, '/api/workspaces/delete', { id: before.current });
  assert.equal(res.status, 400);
  assert.equal(((await res.json()) as { message?: string }).message, 'at least one workspace must remain');
  assert.deepEqual(await get<WsList>(base, '/api/workspaces'), before);
}));

test('删除: 列表里没有的 id → 与内核一样 200,列表原样', async () => withHost(async (base) => {
  await post(base, '/api/fake/reset', { workspaces: SEED });
  const before = await get<WsList>(base, '/api/workspaces');
  const res = await post(base, '/api/workspaces/delete', { id: 'ws-nope' });
  assert.equal(res.status, 200);
  const reply = await res.json() as WsList & { ok: boolean };
  assert.deepEqual({ current: reply.current, items: reply.items }, before);
}));

test('钩子 /api/fake/workspaces: 只换工作区列表 —— Provider、路由、计数都不动(与 /api/fake/reset 的整表重置不同);答复里带着列表', async () => withHost(async (base) => {
  await post(base, '/api/fake/reset', { providers: 'none' });
  await post(base, '/api/task', { text: 'pol3', sessionId: 's-pol3', mode: 'auto' });
  const res = await post(base, '/api/fake/workspaces', { items: SEED, current: 'beta-tools' });
  assert.equal(res.status, 200);
  const reply = await res.json() as { ok?: boolean; workspaces: WsList };
  assert.equal(reply.ok, true);
  assert.deepEqual(reply.workspaces.items.map((w) => [w.name, w.path]), [['alpha-notes', 'C:\\deep\\alpha\\alpha-notes'], ['beta-tools', 'C:\\deep\\beta\\beta-tools']]);
  assert.equal(reply.workspaces.items.find((w) => w.id === reply.workspaces.current)?.name, 'beta-tools');
  assert.deepEqual(await get<WsList>(base, '/api/workspaces'), reply.workspaces, 'GET 看到的是同一份');
  const st = await get<{ providersDetail: unknown[]; model: string }>(base, '/api/state');
  assert.deepEqual(st.providersDetail, [], 'Provider 没被重置');
  assert.equal(st.model, '', '模型路由没被重置');
  assert.equal((await get<{ tasks: number }>(base, '/api/fake/stats')).tasks, 1, '计数没被清零');
}));

test("钩子 /api/fake/workspaces: items = 'default' → 回到默认的那一个", async () => withHost(async (base) => {
  await post(base, '/api/fake/workspaces', { items: SEED });
  assert.equal((await post(base, '/api/fake/workspaces', { items: 'default' })).status, 200);
  assert.deepEqual(await get<WsList>(base, '/api/workspaces'), { current: 'ws-demo', items: [{ id: 'ws-demo', name: 'demo-workspace', path: 'C:\\demo' }] });
}));

test('钩子 /api/fake/workspaces: 给得不对 → 400,列表与 Provider 都不动', async () => withHost(async (base) => {
  for (const bad of [undefined, {}, { items: [] }, { items: 'nope' }, { items: [{ name: 'x' }] }, { items: [42] }]) {
    const res = await post(base, '/api/fake/workspaces', bad);
    assert.equal(res.status, 400, JSON.stringify(bad));
    assert.equal((await get<{ code?: string }>(base, '/api/workspaces')).code, undefined);
  }
  const list = await get<WsList>(base, '/api/workspaces');
  assert.deepEqual(list.items.map((w) => w.name), ['demo-workspace']);
  const st = await get<{ providersDetail: unknown[] }>(base, '/api/state');
  assert.equal(st.providersDetail.length, 2, 'Provider 也没被重置');
}));
