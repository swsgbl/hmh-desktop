/**
 * WFB1:发消息之后的状态判定(纯逻辑;不起浏览器、不连内核)。
 *   - 等待占位的状态机 reduceWait:什么时候出现、什么时候从「正在连接」换成「响应较慢」、什么时候撤下;
 *   - 排队:内核回 queued:true 之后到任务真正开始之前不计时;
 *   - 思考块:增量怎么接、什么时候收尾、折叠预览取什么;
 *   - 侧栏会话时间按本地时区。
 * 规则的出处是 renderer/src/run-feedback.ts 与 local-time.ts。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  reduceWait, waitLabel, elapsedSeconds, isEchoOf, isQueuedReply, findEcho,
  appendThinking, closeThinking, appendItem, thinkingPreview, thinkingSeconds, SLOW_AFTER_MS,
} from '../../apps/desktop/renderer/src/run-feedback.ts';
import { formatLocalTime } from '../../apps/desktop/renderer/src/local-time.ts';

const T0 = 1_700_000_000_000;

/* ---------- 等待占位 ---------- */

test('reduceWait:发送即进入等待;run.started 回流不改起算点;第一段内容或运行结束就撤下', () => {
  const sent = reduceWait(null, { type: 'sent', text: '你好', now: T0 });
  assert.deepStrictEqual(sent, { text: '你好', queued: false, since: T0 });
  assert.strictEqual(reduceWait(sent, { type: 'started', task: '你好', now: T0 + 120 }), sent, '内核的 run.started 回流:仍在等,且从发送那一刻起算');
  assert.strictEqual(reduceWait(sent, { type: 'content' }), null, '正文 / 思考 / 工具活动到了:撤下');
  assert.strictEqual(reduceWait(sent, { type: 'ended' }), null, '运行结束:撤下');
  assert.strictEqual(reduceWait(sent, { type: 'reset' }), null, '换会话 / 停止:撤下');
});

test('reduceWait:内核回 queued:true → 排队中;前一个运行结束也不撤;任务真正开始(run.started)才转回等待并从这一刻计时', () => {
  const queued = reduceWait({ text: '第二条', queued: false, since: T0 }, { type: 'queued' });
  assert.deepStrictEqual(queued, { text: '第二条', queued: true, since: T0 });
  assert.strictEqual(reduceWait(queued, { type: 'ended' }), queued, '排队中收到运行结束(那是前一个运行的):继续等');
  const started = reduceWait(queued, { type: 'started', task: '第二条', now: T0 + 9_000 });
  assert.deepStrictEqual(started, { text: '第二条', queued: false, since: T0 + 9_000 }, '轮到它了:转回等待,已等待秒数从 0 起');
  assert.strictEqual(reduceWait(started, { type: 'content' }), null);
});

test('reduceWait:排队态不因等待久了变成「响应较慢」——waitLabel 在排队时始终是 queued', () => {
  const queued = { text: 'q', queued: true, since: T0 };
  assert.deepStrictEqual(waitLabel(queued, T0), { phase: 'queued', seconds: 0 });
  assert.deepStrictEqual(waitLabel(queued, T0 + 60_000), { phase: 'queued', seconds: 60 });
});

test('waitLabel:不到 5 秒是 connecting;满 5 秒换 slow,秒数实时递增', () => {
  const w = { queued: false, since: T0 };
  assert.deepStrictEqual(waitLabel(w, T0), { phase: 'connecting', seconds: 0 });
  assert.deepStrictEqual(waitLabel(w, T0 + SLOW_AFTER_MS - 1), { phase: 'connecting', seconds: 4 });
  assert.deepStrictEqual(waitLabel(w, T0 + SLOW_AFTER_MS), { phase: 'slow', seconds: 5 });
  assert.deepStrictEqual(waitLabel(w, T0 + 8_400), { phase: 'slow', seconds: 8 });
  assert.equal(elapsedSeconds(T0, T0 - 300), 0, '时钟回拨不为负');
});

test('reduceWait:不是本窗口发起的运行(手机 / TUI / 网页版在同一会话里发)同样给等待反馈;等待中换了别的运行就改成等新的那个', () => {
  const foreign = reduceWait(null, { type: 'started', task: '来自手机', now: T0 });
  assert.deepStrictEqual(foreign, { text: '来自手机', queued: false, since: T0 });
  const other = reduceWait({ text: '第一条', queued: false, since: T0 - 2_000 }, { type: 'started', task: '别的任务', now: T0 });
  assert.deepStrictEqual(other, { text: '别的任务', queued: false, since: T0 });
});

test('reduceWait:queued 的答复晚于内容 / 重置到达,不会把等待状态救活', () => {
  assert.strictEqual(reduceWait(null, { type: 'queued' }), null);
  assert.strictEqual(reduceWait(reduceWait({ text: 'x', queued: false, since: T0 }, { type: 'content' }), { type: 'queued' }), null);
});

/* ---------- 回显识别 ---------- */

test('isEchoOf:内核回显的 task 带附件 / 图片前缀也算同一条(以发送原文结尾);原文为空不认', () => {
  assert.equal(isEchoOf('[images: 1]\n看这张图', '看这张图'), true);
  assert.equal(isEchoOf('[referenced files]\n- a.md\n\n总结一下', '总结一下'), true);
  assert.equal(isEchoOf('总结一下', '看这张图'), false);
  assert.equal(isEchoOf('看这张图', ''), false);
});

test('isQueuedReply:只认 queued === true 的答复', () => {
  assert.equal(isQueuedReply({ ok: true, queued: true }), true);
  assert.equal(isQueuedReply({ ok: true, runId: 'r1' }), false);
  assert.equal(isQueuedReply({ ok: true, queued: 'true' }), false);
  assert.equal(isQueuedReply(null), false);
  assert.equal(isQueuedReply({ error: 'x', code: 'BAD_REQUEST' }), false);
});

test('findEcho:从末尾找最近一条本窗口发的用户消息;排队期间后面又排进了别的条目也找得到;显示文字与 task 不同(图片前缀)也认', () => {
  const local = { kind: 'user', id: 'local-1', text: '@pasted.png\n看这张图', sent: '看这张图' };
  const later = [{ kind: 'assistant', id: 'a', text: '上一个运行的回答' }, { kind: 'turnsum', id: 's', turns: 1, tools: 0, tokens: null }];
  const found = findEcho([later[0], local, ...later], '[images: 1]\n看这张图');
  assert.strictEqual(found, local);
  assert.strictEqual(findEcho([local], '别的话'), undefined, '最近一条本窗口发的消息对不上 = 不是它的回显');
  const fromPhone = { kind: 'user', id: 'u2', text: '来自手机' };
  assert.strictEqual(findEcho([fromPhone, later[0]], '来自手机'), undefined, '不是本窗口发的消息不参与去重');
  const injected = { kind: 'user', id: 'inj-1', text: '补充(已注入运行中任务)' };
  assert.strictEqual(findEcho([local, injected], '[images: 1]\n看这张图'), local, '注入的消息不算一次发送');
});

/* ---------- 思考块 ---------- */

test('思考块:增量接在末尾那块还在进行的思考上;别的条目一到就收尾;之后再来的思考另起一块(正文与思考永远分开存)', () => {
  let items = appendThinking([], '先看看文件', T0);
  assert.deepStrictEqual(items, [{ kind: 'thinking', id: items[0].id, text: '先看看文件', startedAt: T0 }]);
  items = appendThinking(items, '。\n再想想边界', T0 + 300);
  assert.equal(items.length, 1);
  assert.equal(items[0].text, '先看看文件。\n再想想边界');
  assert.equal(items[0].endedAt, undefined, '还在思考');
  const tool = { kind: 'tool', id: 't1', name: 'read_file', argsPreview: '{}' };
  items = appendItem(items, tool, T0 + 900);
  assert.deepStrictEqual(items.map((i) => i.kind), ['thinking', 'tool']);
  assert.equal(items[0].endedAt, T0 + 900, '工具活动一到,思考块到此结束');
  const closed = items[0];
  items = appendThinking(items, '看完了', T0 + 1_000);
  assert.equal(items.length, 3, '新一轮思考另起一块');
  assert.strictEqual(items[0], closed, '已结束的块不再改动');
});

test('思考块:没有可收尾的思考时原数组原样返回(每个正文增量都会调一次,不能白触发渲染);收尾只做一次', () => {
  const plain = [{ kind: 'user', id: 'u', text: 'x' }];
  assert.strictEqual(closeThinking(plain, T0), plain);
  const live = appendThinking([], '想一想', T0);
  const done = closeThinking(live, T0 + 500);
  assert.strictEqual(closeThinking(done, T0 + 900), done);
  assert.equal(done[0].endedAt, T0 + 500);
  assert.strictEqual(closeThinking([], T0).length, 0);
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
});

test('思考时长:不足 1 秒按 1 秒;四舍五入到整秒;结束后以结束时刻为准,不再随时间变', () => {
  assert.equal(thinkingSeconds(T0, undefined, T0 + 200), 1);
  assert.equal(thinkingSeconds(T0, undefined, T0 + 12_600), 13);
  assert.equal(thinkingSeconds(T0, T0 + 4_200, T0 + 999_999), 4, '已结束的块用 endedAt');
});

/* ---------- 侧栏会话时间 ---------- */

test('formatLocalTime:同一个 ISO 时刻在不同时区各显示各的本地时间(UTC+8 / UTC / 纽约跨日)', () => {
  const iso = '2026-12-09T02:41:00.000Z';
  assert.equal(formatLocalTime(iso, 'Asia/Shanghai'), '2026-12-09 10:41');
  assert.equal(formatLocalTime(iso, 'UTC'), '2026-12-09 02:41');
  assert.equal(formatLocalTime(iso, 'America/New_York'), '2026-12-08 21:41');
  assert.equal(formatLocalTime(iso, 'Asia/Kolkata'), '2026-12-09 08:11');
});

test('formatLocalTime:不传时区 = 本机时区;午夜是 00 不是 24;年月日时分都补零', () => {
  const iso = '2026-01-02T00:05:00.000Z';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  const want = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  assert.equal(formatLocalTime(iso), want);
  assert.equal(formatLocalTime('2026-01-02T00:05:00Z', 'UTC'), '2026-01-02 00:05');
});

test('formatLocalTime:解析不了的时间串退回"截前 16 位"的旧显示,不抛错', () => {
  assert.equal(formatLocalTime('not-a-time', 'UTC'), 'not-a-time');
  assert.equal(formatLocalTime('', 'UTC'), '');
});
