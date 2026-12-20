// LOC-F3b 界面里的判断(发消息之后的反馈那一块):被测对象是 model/StreamUi.ets 的原样拷贝 tests/stream-ui-ets.ts(只改 import 路径),
// 不是另写的一份 —— 列表项的刷新键决定界面会不会「停在旧样子」, 这类毛病截图不一定看得出, 所以单独在这里验。
// 宿主机跑: node --import tsx --test apps/ohos/tests/stream-ui.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { itemSegKey, idIn, idSet, waitText, thinkTitle, textStamp } from './stream-ui-ets.ts';
import { StreamItem, FailureEntry } from './stream-items-ets.ts';
import { WaitState, SLOW_AFTER_MS, reduceWait, waitAction } from './run-feedback.ts';

test('绑定:tests/stream-ui-ets.ts 是 model/StreamUi.ets 的原样拷贝(只许 import 路径不同)', () => {
  const lf = (p: string): string => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const ets = lf('../entry/src/main/ets/model/StreamUi.ets');
  const want = ets.split("from './StreamItems'").join("from './stream-items-ets.ts'").split("from './RunFeedback'").join("from './run-feedback.ts'");
  assert.equal(lf('./stream-ui-ets.ts'), want, '拷贝与源码不一致(改了 StreamUi.ets 就重新 cp + sed)');
});

const T0 = 1700000000000;
const think = (id: string, text: string, live: boolean, seconds = 8): StreamItem => {
  const it = new StreamItem();
  it.kind = 'thinking';
  it.id = id;
  it.text = text;
  it.thinkStartedAt = T0;
  it.thinkEndedAt = live ? -1 : T0 + seconds * 1000;
  return it;
};
const fail = (id: string, n: number, stopped = false): StreamItem => {
  const it = new StreamItem();
  it.kind = 'error';
  it.id = id;
  it.failures = [];
  for (let i = 0; i < n; i++) {
    it.failures.push(new FailureEntry('UNKNOWN', `boom ${i}`));
  }
  it.stopped = stopped;
  return it;
};
const user = (id: string): StreamItem => {
  const it = new StreamItem();
  it.kind = 'user';
  it.id = id;
  it.text = '你好';
  return it;
};
const approval = (id: string, decided: boolean | null): StreamItem => {
  const it = new StreamItem();
  it.kind = 'approval';
  it.id = id;
  it.decided = decided;
  return it;
};
const plain = (u: { key: string; n: number }): object => ({ key: u.key, n: u.n });

/* ---------- 列表项的刷新键(ForEach 同 key 不重跑 itemGen) ---------- */

test('key:审批段沿用 O3-10 的写法 —— 前缀 sg:段位:类型:id,decided 编进去', () => {
  assert.equal(itemSegKey(3, approval('ap1', null), '', [], []), 'sg:3:approval:ap1:d:null');
  assert.equal(itemSegKey(3, approval('ap1', true), '', [], []), 'sg:3:approval:ap1:d:true');
  assert.equal(itemSegKey(0, user('u1'), '', [], []), 'sg:0:user:u1');
  assert.equal(itemSegKey(0, user('u1'), 'someone-else', [], []), 'sg:0:user:u1', '排队标记记在别的条目上时, 这条不带');
});

test('key:用户气泡 —— 只有「就是排队中的那条」才带排队标记;轮到它开始(标记撤掉)key 变, 节点重画', () => {
  const before = itemSegKey(0, user('u1'), '', [], []);
  const queued = itemSegKey(0, user('u1'), 'u1', [], []);
  assert.equal(queued, 'sg:0:user:u1:q');
  assert.notEqual(before, queued);
  assert.equal(itemSegKey(0, user('u1'), '', [], []), before, '标记撤掉后回到原来的 key');
});

test('key:进行中的思考块 —— 文本变 / 结束 / 展开收起, key 都要变;都没变时 key 不变(不白白重画)', () => {
  const a = think('t1', '先想', true);
  const b = think('t1', '先想想一想', true);
  const k0 = itemSegKey(2, a, '', [], []);
  assert.equal(itemSegKey(2, a, '', [], []), k0, '内容没变 → key 不变');
  assert.notEqual(itemSegKey(2, b, '', [], []), k0, '来了新的一段');
  assert.notEqual(itemSegKey(2, think('t1', '先想', false), '', [], []), k0, '思考结束');
  assert.notEqual(itemSegKey(2, a, '', ['t1'], []), k0, '点开');
  assert.equal(itemSegKey(2, a, '', ['t9'], []), k0, '别的块展开不影响它');
  assert.equal(itemSegKey(2, a, '', [], ['t1']), k0, '失败卡的展开清单不影响思考块');
});

test('key:思考文本到了上限(长度不再变)之后, 靠末尾的字认出新内容', () => {
  const cap = 'a'.repeat(40000);
  const a = think('t1', cap, true);
  const b = think('t1', (cap + 'b').slice(-40000), true);   // 到了上限之后再来一个字: 最前面挤掉一个, 长度不变
  assert.equal(b.text.startsWith('a') && b.text.endsWith('ab'), true, '构造对了: 只在末尾差一个字');
  assert.equal(a.text.length, b.text.length, '两段都是上限长度');
  assert.equal(textStamp(a.text), `40000:${'a'.repeat(16)}`);
  assert.equal(textStamp(b.text), `40000:${'a'.repeat(15)}b`);
  assert.notEqual(itemSegKey(0, a, '', [], []), itemSegKey(0, b, '', [], []));
});

test('key:失败卡 —— 并进来一条 / 变成已停止 / 展开收起, key 都要变;内容没变时不变', () => {
  const k1 = itemSegKey(1, fail('e1', 1), '', [], []);
  assert.equal(itemSegKey(1, fail('e1', 1), '', [], []), k1);
  assert.notEqual(itemSegKey(1, fail('e1', 2), '', [], []), k1, '同一运行里又来一条失败, 合成一张卡');
  assert.notEqual(itemSegKey(1, fail('e1', 1, true), '', [], []), k1, '按「已停止」说');
  assert.notEqual(itemSegKey(1, fail('e1', 1), '', [], ['e1']), k1, '点开「查看详情」');
  assert.equal(itemSegKey(1, fail('e1', 1), '', ['e1'], []), k1, '思考块的展开清单不影响失败卡');
});

test('key:段位不同 / 条目不同, key 互不相同', () => {
  const keys = [
    itemSegKey(0, user('u1'), 'u1', [], []),
    itemSegKey(1, user('u1'), '', [], []),
    itemSegKey(1, user('u2'), '', [], []),
    itemSegKey(2, think('t1', 'x', true), '', [], []),
    itemSegKey(3, fail('e1', 1), '', [], []),
  ];
  assert.equal(new Set(keys).size, keys.length);
});

/* ---------- 展开清单 ---------- */

test('展开清单:加 / 去;没变化时返回的是同一份数组(不触发重绘);空 id 不动', () => {
  const empty: string[] = [];
  const one = idSet(empty, 'a', true);
  assert.deepStrictEqual(one, ['a']);
  assert.notEqual(one, empty);
  assert.equal(idIn(one, 'a'), true);
  assert.equal(idIn(one, 'b'), false);
  assert.equal(idIn(one, ''), false, '空 id 不算在清单里');
  assert.equal(idSet(one, 'a', true), one, '已经展开的再「展开」→ 原来那份');
  assert.equal(idSet(one, 'b', false), one, '没展开的再「收起」→ 原来那份');
  assert.equal(idSet(one, '', true), one);
  const two = idSet(one, 'b', true);
  assert.deepStrictEqual(two, ['a', 'b']);
  const back = idSet(two, 'a', false);
  assert.deepStrictEqual(back, ['b']);
  assert.equal(idIn(back, 'a'), false);
});

/* ---------- 显示哪一句 ---------- */

test('等待占位:排队中… / 正在连接模型… / 模型响应较慢,已等待 N 秒…(Windows WaitIndicator.tsx L17)', () => {
  const w = (text: string, queued: boolean, since: number): WaitState => ({ text, queued, since });
  assert.deepStrictEqual(plain(waitText(w('a', true, T0), T0 + 99999)), { key: 'stream.waitQueued', n: 0 }, '排队中不计时');
  assert.deepStrictEqual(plain(waitText(w('a', false, T0), T0)), { key: 'stream.waitConnecting', n: 0 });
  assert.deepStrictEqual(plain(waitText(w('a', false, T0), T0 + SLOW_AFTER_MS - 1)), { key: 'stream.waitConnecting', n: 0 }, '5 秒之内还是「正在连接」');
  assert.deepStrictEqual(plain(waitText(w('a', false, T0), T0 + SLOW_AFTER_MS)), { key: 'stream.waitSlow', n: 5 }, '满 5 秒转「响应较慢」');
  assert.deepStrictEqual(plain(waitText(w('a', false, T0), T0 + SLOW_AFTER_MS + 2500)), { key: 'stream.waitSlow', n: 7 }, '秒数向下取整');
  // 排队的那条轮到自己:转回等待, 从这一刻计时(与归约器 reduceWait 同一套状态)
  const s = reduceWait(w('a', true, T0), waitAction('started', 'a', T0 + 20000));
  assert.notEqual(s, null);
  assert.deepStrictEqual(plain(waitText(s as WaitState, T0 + 20000 + 1000)), { key: 'stream.waitConnecting', n: 0 });
  assert.deepStrictEqual(plain(waitText(s as WaitState, T0 + 20000 + 26000)), { key: 'stream.waitSlow', n: 26 });
});

test('思考块标题:进行中「思考中…」;结束后「思考了 N 秒」, 恰好 1 秒用单数那一句的键(Windows i18n thinkingDone)', () => {
  assert.deepStrictEqual(plain(thinkTitle(think('t', 'x', true))), { key: 'stream.thinkingLive', n: 0 });
  assert.deepStrictEqual(plain(thinkTitle(think('t', 'x', false, 1))), { key: 'stream.thinkingDoneOne', n: 1 });
  assert.deepStrictEqual(plain(thinkTitle(think('t', 'x', false, 8))), { key: 'stream.thinkingDone', n: 8 });
  assert.deepStrictEqual(plain(thinkTitle(think('t', 'x', false, 0))), { key: 'stream.thinkingDoneOne', n: 1 }, '不足 1 秒按 1 秒算');
});
