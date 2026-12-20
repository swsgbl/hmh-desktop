// LOC-F3a 回归:发消息之后到第一段内容之前的反馈(Windows scripts/__tests__/ui-run-feedback.test.mjs 的深开鸿对应;侧栏时间在 local-time.test.ts)。
// 纯逻辑:不起界面、不连内核。
// 另有「绑定」测试:tests/run-feedback.ts 必须与 entry 源码 model/RunFeedback.ets 一字不差(只许 import 路径不同);
// tests/stream-items-ets.ts 必须与 model/StreamItems.ets 逐字相同 —— 抄一份源码来测,就得证明抄的是现在这份(宿主机跑;设备上没有 tsx)。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  reduceWait, waitAction, waitLabel, elapsedSeconds, isEchoOf, isQueuedReply, findEcho,
  appendThinking, closeThinking, appendItem, thinkingPreview, thinkingSeconds,
  SLOW_AFTER_MS, QUEUE_FALLBACK_MS, STOP_GRACE_MS, WaitState,
} from './run-feedback.ts';
import { StreamItem, ItemKind, FailureEntry, cloneStreamItem } from './stream-items-ets.ts';

const here = dirname(fileURLToPath(import.meta.url));
const modelDir = join(here, '..', 'entry', 'src', 'main', 'ets', 'model');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const T0 = 1700000000000;

/** 造一条条目(字段缺省值与 StreamItem 一致;不用类型断言,字段名改坏了测试就跑不起来)。 */
function item(kind: ItemKind, id: string): StreamItem {
  const it = new StreamItem();
  it.kind = kind;
  it.id = id;
  return it;
}

/* ---------- 等待占位 ---------- */

test('reduceWait:发送即进入等待;run.started 回流不改起算点;第一段内容或运行结束就撤下', () => {
  const sent = reduceWait(null, waitAction('sent', '你好', T0));
  assert.deepStrictEqual(sent, { text: '你好', queued: false, since: T0 });
  assert.strictEqual(reduceWait(sent, waitAction('started', '你好', T0 + 120)), sent, '内核的 run.started 回流:仍在等,且从发送那一刻起算');
  assert.strictEqual(reduceWait(sent, waitAction('content')), null, '正文 / 思考 / 工具活动到了:撤下');
  assert.strictEqual(reduceWait(sent, waitAction('ended')), null, '运行结束:撤下');
  assert.strictEqual(reduceWait(sent, waitAction('reset')), null, '换会话 / 停止:撤下');
});

test('reduceWait:内核回 queued:true → 排队中;前一个运行结束也不撤;任务真正开始(run.started)才转回等待并从这一刻计时', () => {
  const w: WaitState = { text: '第二条', queued: false, since: T0 };
  const queued = reduceWait(w, waitAction('queued'));
  assert.deepStrictEqual(queued, { text: '第二条', queued: true, since: T0 });
  assert.strictEqual(reduceWait(queued, waitAction('ended')), queued, '排队中收到运行结束(那是前一个运行的):继续等');
  const started = reduceWait(queued, waitAction('started', '第二条', T0 + 9000));
  assert.deepStrictEqual(started, { text: '第二条', queued: false, since: T0 + 9000 }, '轮到它了:转回等待,已等待秒数从 0 起');
  assert.strictEqual(reduceWait(started, waitAction('content')), null);
});

test('reduceWait:排队中开始的是别的运行(不是自己那条)→ 改成等那个新的运行,不再算排队', () => {
  const queued: WaitState = { text: '第二条', queued: true, since: T0 };
  assert.deepStrictEqual(reduceWait(queued, waitAction('started', '别的任务', T0 + 5000)), { text: '别的任务', queued: false, since: T0 + 5000 });
});

test('reduceWait:排队态不因等待久了变成「响应较慢」——waitLabel 在排队时始终是 queued', () => {
  const queued: WaitState = { text: 'q', queued: true, since: T0 };
  assert.deepStrictEqual(waitLabel(queued, T0), { phase: 'queued', seconds: 0 });
  assert.deepStrictEqual(waitLabel(queued, T0 + 60000), { phase: 'queued', seconds: 60 });
});

test('waitLabel:不到 5 秒是 connecting;满 5 秒换 slow,秒数实时递增', () => {
  const w: WaitState = { queued: false, since: T0 };
  assert.deepStrictEqual(waitLabel(w, T0), { phase: 'connecting', seconds: 0 });
  assert.deepStrictEqual(waitLabel(w, T0 + SLOW_AFTER_MS - 1), { phase: 'connecting', seconds: 4 });
  assert.deepStrictEqual(waitLabel(w, T0 + SLOW_AFTER_MS), { phase: 'slow', seconds: 5 });
  assert.deepStrictEqual(waitLabel(w, T0 + 8400), { phase: 'slow', seconds: 8 });
  assert.equal(elapsedSeconds(T0, T0 - 300), 0, '时钟回拨不为负');
});

test('reduceWait:不是本窗口发起的运行(手机 / TUI / 网页版在同一会话里发)同样给等待反馈;等待中换了别的运行就改成等新的那个', () => {
  assert.deepStrictEqual(reduceWait(null, waitAction('started', '来自手机', T0)), { text: '来自手机', queued: false, since: T0 });
  const first: WaitState = { text: '第一条', queued: false, since: T0 - 2000 };
  assert.deepStrictEqual(reduceWait(first, waitAction('started', '别的任务', T0)), { text: '别的任务', queued: false, since: T0 });
});

test('reduceWait:queued 的答复晚于内容 / 重置到达,不会把等待状态救活', () => {
  assert.strictEqual(reduceWait(null, waitAction('queued')), null);
  const w: WaitState = { text: 'x', queued: false, since: T0 };
  assert.strictEqual(reduceWait(reduceWait(w, waitAction('content')), waitAction('queued')), null);
});

test('常量与 Windows 一致(5 秒转慢 / 排队兜底 3 秒 / 停止宽限 15 秒)', () => {
  assert.equal(SLOW_AFTER_MS, 5000);
  assert.equal(QUEUE_FALLBACK_MS, 3000);
  assert.equal(STOP_GRACE_MS, 15000);
});

/* ---------- 回显识别 ---------- */

test('isEchoOf:内核回显的 task 带附件 / 图片前缀也算同一条(以发送原文结尾);原文为空不认', () => {
  assert.equal(isEchoOf('[images: 1]\n看这张图', '看这张图'), true);
  assert.equal(isEchoOf('[referenced files]\n- a.md\n\n总结一下', '总结一下'), true);
  assert.equal(isEchoOf('总结一下', '看这张图'), false);
  assert.equal(isEchoOf('看这张图', ''), false);
  assert.equal(isEchoOf('看这张图,再想想', '看这张图'), false, '原文出现在中间不算(要以它结尾)');
});

test('isQueuedReply:只认 queued === true 的答复', () => {
  assert.equal(isQueuedReply({ ok: true, queued: true }), true);
  assert.equal(isQueuedReply({ ok: true, runId: 'r1' }), false);
  assert.equal(isQueuedReply({ ok: true, queued: 'true' }), false);
  assert.equal(isQueuedReply(null), false);
  assert.equal(isQueuedReply(undefined), false);
  assert.equal(isQueuedReply({ error: 'x', code: 'BAD_REQUEST' }), false);
  assert.equal(isQueuedReply('queued'), false, '不是对象');
});

test('findEcho:从末尾找最近一条本窗口发的用户消息;排队期间后面又排进了别的条目也找得到;显示文字与 task 不同(图片前缀)也认', () => {
  const local = item('user', 'local-1');
  local.text = '@pasted.png\n看这张图';
  local.sent = '看这张图';
  const answer = item('assistant', 'a');
  answer.text = '上一个运行的回答';
  const sum = item('turnsum', 's');
  const found = findEcho([answer, local, answer, sum], '[images: 1]\n看这张图');
  assert.strictEqual(found, local);
  assert.strictEqual(findEcho([local], '别的话'), null, '最近一条本窗口发的消息对不上 = 不是它的回显');
  const fromPhone = item('user', 'u2');
  fromPhone.text = '来自手机';
  assert.strictEqual(findEcho([fromPhone, answer], '来自手机'), null, '不是本窗口发的消息不参与去重');
  const injected = item('user', 'inj-1');
  injected.text = '补充(已注入运行中任务)';
  assert.strictEqual(findEcho([local, injected], '[images: 1]\n看这张图'), local, '注入的消息不算一次发送');
  assert.strictEqual(findEcho([], '随便'), null);
  // 只有「最近一条本窗口发的」说了算:它对不上,再往前有对得上的也不认
  const older = item('user', 'older');
  older.sent = '旧的一条';
  assert.strictEqual(findEcho([older, local], '旧的一条'), null, '最近一条本窗口发的对不上 = 不是它的回显');
  assert.strictEqual(findEcho([older, local], '看这张图'), local);
});

test('StreamItem 新字段的缺省值(sent 空 = 不是本窗口发的;思考时刻 -1 = 无 / 还在进行;失败列表空;未停止)', () => {
  const it = new StreamItem();
  assert.equal(it.sent, '');
  assert.equal(it.thinkStartedAt, -1);
  assert.equal(it.thinkEndedAt, -1);
  assert.deepStrictEqual(it.failures, []);
  assert.equal(it.stopped, false);
  assert.equal(cloneStreamItem(it).thinkEndedAt, -1);
});

test('cloneStreamItem 全字段都拷到(StreamItem 加字段忘了拷,这里会红)', () => {
  const src = item('error', 'e1');
  // 每个字段都给一个与缺省值不同的值, 按类型给
  for (const k of Object.keys(src)) {
    const d = src[k as keyof StreamItem];
    if (typeof d === 'number') (src as Record<string, unknown>)[k] = 7;
    else if (typeof d === 'boolean') (src as Record<string, unknown>)[k] = true;
    else if (d === null) (src as Record<string, unknown>)[k] = 'x';
    else if (Array.isArray(d)) (src as Record<string, unknown>)[k] = [new FailureEntry('a', 'b')];
    else (src as Record<string, unknown>)[k] = `v_${k}`;
  }
  const c = cloneStreamItem(src);
  assert.notStrictEqual(c, src);
  assert.deepStrictEqual(Object.keys(c), Object.keys(src), '字段清单相同、顺序相同');
  for (const k of Object.keys(src)) assert.deepStrictEqual(c[k as keyof StreamItem], src[k as keyof StreamItem], `字段 ${k} 没拷到`);
});

/* ---------- 思考块 ---------- */

test('思考块:增量接在末尾那块还在进行的思考上;别的条目一到就收尾;之后再来的思考另起一块(正文与思考永远分开存)', () => {
  let items = appendThinking([], '先看看文件', T0);
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, 'thinking');
  assert.equal(items[0].text, '先看看文件');
  assert.equal(items[0].thinkStartedAt, T0);
  assert.equal(items[0].thinkEndedAt, -1, '还在思考');
  assert.match(items[0].id, /^think-/);
  const first = items[0];
  items = appendThinking(items, '。\n再想想边界', T0 + 300);
  assert.equal(items.length, 1);
  assert.equal(items[0].text, '先看看文件。\n再想想边界');
  assert.equal(items[0].thinkEndedAt, -1, '还在思考');
  assert.notStrictEqual(items[0], first, '不改原对象(界面靠新对象才知道要刷新)');
  const tool = item('tool', 't1');
  tool.name = 'read_file';
  tool.argsPreview = '{}';
  items = appendItem(items, tool, T0 + 900);
  assert.deepStrictEqual(items.map((i) => i.kind), ['thinking', 'tool']);
  assert.equal(items[0].thinkEndedAt, T0 + 900, '工具活动一到,思考块到此结束');
  const closed = items[0];
  items = appendThinking(items, '看完了', T0 + 1000);
  assert.equal(items.length, 3, '新一轮思考另起一块');
  assert.strictEqual(items[0], closed, '已结束的块不再改动');
  assert.equal(items[2].thinkStartedAt, T0 + 1000);
});

test('思考块:已结束的块后面再来思考 = 另起一块(正文开始收尾了思考, 之后模型又思考)', () => {
  const done = closeThinking(appendThinking([], '想一想', T0), T0 + 100);
  const again = appendThinking(done, '又想', T0 + 200);
  assert.equal(again.length, 2, '另起一块');
  assert.equal(again[0].text, '想一想');
  assert.equal(again[0].thinkEndedAt, T0 + 100, '已结束的块不再改动');
  assert.equal(again[1].text, '又想');
  assert.equal(again[1].thinkStartedAt, T0 + 200);
  assert.equal(again[1].thinkEndedAt, -1, '新的一块还在进行');
});

test('思考块:没有可收尾的思考时原数组原样返回(每个正文增量都会调一次,不能白触发渲染);收尾只做一次', () => {
  const u = item('user', 'u');
  u.text = 'x';
  const plain = [u];
  assert.strictEqual(closeThinking(plain, T0), plain);
  const live = appendThinking([], '想一想', T0);
  const done = closeThinking(live, T0 + 500);
  assert.strictEqual(closeThinking(done, T0 + 900), done);
  assert.equal(done[0].thinkEndedAt, T0 + 500);
  assert.strictEqual(closeThinking([], T0).length, 0);
  assert.strictEqual(appendItem([], u, T0)[0], u);
});

test('思考文本只留最近 40000 字符(留末尾)', () => {
  let items = appendThinking([], 'a'.repeat(30000), T0);
  items = appendThinking(items, 'b'.repeat(20000), T0 + 1);
  assert.equal(items.length, 1);
  assert.equal(items[0].text.length, 40000);
  assert.ok(items[0].text.startsWith('a'.repeat(20000)) && items[0].text.endsWith('b'.repeat(20000)), '留的是末尾');
});

test('思考预览:取最新一行;超过 80 个字留末尾(最新的部分)并在前面加省略号;按字符切不切坏 emoji;没有内容给空串', () => {
  assert.equal(thinkingPreview('第一行\n\n  第二行  \n\n'), '第二行');
  const long = 'a'.repeat(100);
  assert.equal(thinkingPreview(long), `…${'a'.repeat(80)}`);
  assert.equal(thinkingPreview(`${long}结尾`), `…${'a'.repeat(78)}结尾`);
  assert.equal(thinkingPreview(`${long}\n短的一行`), '短的一行', '不到 80 字的最新行整行显示');
  assert.equal(thinkingPreview('😀'.repeat(90)), `…${'😀'.repeat(80)}`);
  assert.equal(thinkingPreview(''), '');
  assert.equal(thinkingPreview('\n\n  \n'), '');
  assert.equal(thinkingPreview('abcdef', 3), '…def', '上限可传');
});

test('思考时长:不足 1 秒按 1 秒;四舍五入到整秒;结束后以结束时刻为准,不再随时间变', () => {
  assert.equal(thinkingSeconds(T0, -1, T0 + 200), 1);
  assert.equal(thinkingSeconds(T0, -1, T0 + 12600), 13);
  assert.equal(thinkingSeconds(T0, T0 + 4200, T0 + 999999), 4, '已结束的块用 endedAt');
});

/* ---------- 绑定 ---------- */

test('绑定:tests/run-feedback.ts 与 model/RunFeedback.ets 一字不差(只许 import 路径不同)', () => {
  const ets = lf(join(modelDir, 'RunFeedback.ets'));
  assert.ok(ets.includes("from './StreamItems'"), '源码的 import 路径变了,这条规范化规则要跟着改');
  assert.equal(lf(join(here, 'run-feedback.ts')), ets.split("from './StreamItems'").join("from './stream-items-ets.ts'"));
});

test('绑定:tests/stream-items-ets.ts 是 model/StreamItems.ets 的原样拷贝', () => {
  assert.equal(lf(join(here, 'stream-items-ets.ts')), lf(join(modelDir, 'StreamItems.ets')));
});
