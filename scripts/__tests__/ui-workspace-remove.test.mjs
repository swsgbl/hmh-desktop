/**
 * POL3:工作区行行尾的「移除」叉 —— 纯规则与「点了之后」的流程,不起界面;菜单里量出来的样子(叉在、当前行禁用、点了移除并提示)由验收驱动 pol3 一节断言。
 *   - wsRemoveReject:内核拒删工作区时回的原文 → 词条键(与深开鸿 wsRemoveErrorKey 同一条规则);别的错误 → null(调用方按通用错误处理)。
 *   - wsRemoveControl:每一行的叉长什么样(无障碍名 / 提示 / 禁不禁)。
 *   - removeWorkspaceWith:点叉之后 —— 成了用回执里的列表换掉旧的并提示;拒删的两条翻成中文;别的错误照原文。
 *     界面上到不了拒删(当前工作区那行的叉是禁用的),所以这一段只在这里测:依赖都是假的。
 * 规则的出处:renderer/src/workspace-remove.ts。表驱动:一条输入一条测试,红了直接看出是哪一条。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { errorText } from '../../apps/desktop/renderer/src/host-error.ts';
import { removeWorkspaceWith, wsRemoveControl, wsRemoveReject } from '../../apps/desktop/renderer/src/workspace-remove.ts';

/** 内核回 { error: '…' } 时 client 包出来、再经 hostCall 的 JSON.stringify 传到界面的样子。 */
const KERNEL = (status, body) => JSON.stringify({ detail: { code: 'HOST_NOT_READY', message: `HTTP ${status}: ${JSON.stringify(body)}`, retryable: false } });
/** 假主机的错误体(DesktopError 的形状)经 hostCall 传过来的样子。 */
const FAKE = (message) => JSON.stringify({ detail: { code: 'SCHEMA_MISMATCH', message, retryable: false } });

const REJECT = [
  ['cannot delete the active workspace', 'active', '内核原文:当前工作区'],
  ['Cannot Delete the Active Workspace', 'active', '不分大小写'],
  ['at least one workspace must remain', 'last', '内核原文:最后一个'],
  [FAKE('cannot delete the active workspace'), 'active', '假主机的错误体'],
  [KERNEL(400, { error: 'cannot delete the active workspace' }), 'active', '内核的错误体经桥传过来的样子'],
  [KERNEL(400, { error: 'at least one workspace must remain' }), 'last', '内核的错误体:最后一个'],
  ['{"detail":{"code":"HOST_NOT_READY","message":"HTTP 400: {\\"error\\":\\"cannot delete the active workspace\\"","retrya', 'active', '截断的 JSON 也认得出'],
  ['HTTP 500', null, '别的错误'],
  ['HTTP 404', null, '别的错误'],
  ['', null, '空'],
];
for (const [message, want, why] of REJECT) {
  test(`wsRemoveReject: ${message} → ${JSON.stringify(want)}(${why})`, () => {
    assert.equal(wsRemoveReject(errorText(message)), want);
  });
}

test('wsRemoveReject: 短语出现在句子中间也认;不改输入', () => {
  const s = 'x cannot delete the active workspace y';
  assert.equal(wsRemoveReject(s), 'active');
  assert.equal(s, 'x cannot delete the active workspace y');
});

const DOCK = {
  wsRemoveAria: (name) => `移除工作区 ${name}`,
  wsRemoveOff: '当前工作区(先切换到别的工作区才能移除)',
};
const noop = () => {};

test('wsRemoveControl:别的行 → 「移除工作区 <名字>」,能点,没有多余的提示文字', () => {
  const c = wsRemoveControl(DOCK, 'beta-tools', false, noop);
  assert.equal(c.label, '移除工作区 beta-tools');
  assert.equal(c.disabled, undefined);
  assert.equal(c.tip, undefined);
  assert.equal(c.onRemove, noop);
});

test('wsRemoveControl:当前工作区那行 → 禁用;无障碍名 = 说明 + 名字,提示 = 说明', () => {
  const c = wsRemoveControl(DOCK, 'alpha-notes', true, noop);
  assert.equal(c.disabled, true);
  assert.equal(c.label, '当前工作区(先切换到别的工作区才能移除) alpha-notes');
  assert.equal(c.tip, '当前工作区(先切换到别的工作区才能移除)');
  assert.equal(c.onRemove, noop);
});

/* ---------- 点叉之后(removeWorkspaceWith):依赖都是假的,记下每一次调用 ---------- */

const FULL = {
  ...DOCK,
  wsRemoved: (name) => `已移除工作区「${name}」`,
  wsRemoveActive: '当前工作区不能移除,请先切换到别的工作区。',
  wsRemoveLast: '至少要保留一个工作区。',
  wsRemoveFailed: (e) => `移除工作区失败:${e}`,
};
/** 假的依赖。remove 答什么由 reply 定(值,或按 id 算的函数);ws-0 叫 alpha-notes、ws-1 叫 beta-tools。 */
function rig(reply) {
  const calls = [];
  const deps = {
    remove: async (id) => { calls.push(['remove', id]); return typeof reply === 'function' ? reply(id) : reply; },
    nameOf: (id) => ['alpha-notes', 'beta-tools'][Number(id.slice(3))] ?? id,
    show: (list) => { calls.push(['show', list]); },
    reload: async () => { calls.push(['reload']); },
    toast: (text, kind) => { calls.push(['toast', kind, text]); },
    dock: FULL,
  };
  return { deps, calls };
}
const AFTER = [{ id: 'ws-0', name: 'alpha-notes', path: 'C:\\a' }];

test('removeWorkspaceWith: 成功、回执带着列表 → 用回执里的列表换掉旧的,再提示成功;不再拉一次', async () => {
  const reply = { ok: true, current: 'ws-0', items: AFTER };
  const { deps, calls } = rig(reply);
  await removeWorkspaceWith(deps, 'ws-1');
  assert.deepEqual(calls, [['remove', 'ws-1'], ['show', { current: 'ws-0', items: AFTER }], ['toast', 'success', '已移除工作区「beta-tools」']]);
});

test('removeWorkspaceWith: 成功、但回执里没带列表 → 再拉一次,再提示成功;不拿空列表去换', async () => {
  for (const reply of [{ ok: true }, { ok: true, items: AFTER }, { ok: true, current: 'ws-0' }]) {
    const { deps, calls } = rig(reply);
    await removeWorkspaceWith(deps, 'ws-1');
    assert.deepEqual(calls, [['remove', 'ws-1'], ['reload'], ['toast', 'success', '已移除工作区「beta-tools」']], JSON.stringify(reply));
  }
});

test('removeWorkspaceWith: 列表里找不到这个 id → 提示里拿 id 当名字(照旧提示成功)', async () => {
  const { deps, calls } = rig({ ok: true, current: 'ws-0', items: AFTER });
  await removeWorkspaceWith(deps, 'ws-nope');
  assert.equal(calls[2]?.[2], '已移除工作区「ws-nope」');
});

const FAILS = [
  ['内核拒删 · 当前工作区(内核的错误体经桥传过来的样子)', KERNEL(400, { error: 'cannot delete the active workspace' }), '当前工作区不能移除,请先切换到别的工作区。'],
  ['内核拒删 · 最后一个(假主机的错误体)', FAKE('at least one workspace must remain'), '至少要保留一个工作区。'],
  ['别的错误:状态行', 'HTTP 500', '移除工作区失败:HTTP 500'],
  ['别的错误:主进程自己给的一句', 'host not ready (connecting)', '移除工作区失败:host not ready (connecting)'],
  ['别的错误:内核的 { error } 原文(不留花括号)', KERNEL(500, { error: 'disk on fire' }), '移除工作区失败:disk on fire'],
];
for (const [why, error, want] of FAILS) {
  test(`removeWorkspaceWith: ${why} → 只提示「${want}」;不动列表、不再拉`, async () => {
    const { deps, calls } = rig({ error, code: 'BRIDGE_ERROR' });
    await removeWorkspaceWith(deps, 'ws-1');
    assert.deepEqual(calls, [['remove', 'ws-1'], ['toast', 'error', want]]);
  });
}
