import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOST_READY, shouldRefetchOnHost } from './host-ready.ts';

// FIX-15 第 1 项: 「上一次不是 ready、这一次是 ready 才触发」—— 边沿检测, 不是电平检测

test('shouldRefetchOnHost: off → ready 触发(地址改坏重启 → 设置改回保存 → startSse onOpen)', () => {
  assert.equal(shouldRefetchOnHost('off', 'ready'), true);
});

test('shouldRefetchOnHost: 初值(off 默认)→ ready 触发(向导就绪 / 启动 bootstrap 连上)', () => {
  assert.equal(shouldRefetchOnHost('off', 'ready'), true);
  assert.equal(shouldRefetchOnHost('', 'ready'), true);
});

test('shouldRefetchOnHost: ready → ready 不触发(打开会话 startSse(id) 重开 SSE, onOpen 再写同值)', () => {
  assert.equal(shouldRefetchOnHost('ready', 'ready'), false);
});

test('shouldRefetchOnHost: ready → off 不触发(断线只更新状态点, 不拉; 拉了也是网络不可达)', () => {
  assert.equal(shouldRefetchOnHost('ready', 'off'), false);
});

test('shouldRefetchOnHost: off → off 不触发(重试仍连不上)', () => {
  assert.equal(shouldRefetchOnHost('off', 'off'), false);
});

test('shouldRefetchOnHost: 任意非 ready 旧值 → ready 都触发(其它状态字串容错)', () => {
  assert.equal(shouldRefetchOnHost('stopped', 'ready'), true);
  assert.equal(shouldRefetchOnHost('starting', 'ready'), true);
  assert.equal(shouldRefetchOnHost('stopped', 'starting'), false);
});

test('shouldRefetchOnHost: 完整序列 —— 只有进入 ready 的那一步拉一次, 在 ready 内部停留不重复', () => {
  const seq = ['off', 'off', 'ready', 'ready', 'ready', 'off', 'ready', 'off', 'off'];
  let prev = 'off';
  let pulls = 0;
  for (const next of seq) {
    if (shouldRefetchOnHost(prev, next)) pulls++;
    prev = next;
  }
  assert.equal(pulls, 2);
});

test('HOST_READY 常量 = ready(AppStore.notifySse connected ? ready : off)', () => {
  assert.equal(HOST_READY, 'ready');
});

// LOC-F1 缺陷 2 回归锁: 演示态 → 采用本机内核。
// 退步成因: 演示时 hostState 已是 ready, 保存地址重连后仍 ready, 同值不触发 @Watch → 侧栏停留在演示会话。
// 修法: AppStore.exitDemo 后 startSse 真实分支先补一次 off, onOpen 再 ready → 侧栏拿到真实上升沿重拉。
test('LOC-F1: 演示 ready → 退演示 off → 真实 ready, 恰好重拉一次(侧栏切回真实内核列表)', () => {
  let prev = 'ready';   // 演示态假宿主已连接
  let pulls = 0;
  for (const next of ['off', 'ready']) {
    if (shouldRefetchOnHost(prev, next)) pulls++;
    prev = next;
  }
  assert.equal(pulls, 1);
});

test('LOC-F1: 若退演示不补 off(旧 v7 行为), ready → ready 不重拉 = 演示数据残留(本条锁旧 bug 的成因)', () => {
  assert.equal(shouldRefetchOnHost('ready', 'ready'), false);
});
