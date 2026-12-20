// LOC-F3b 回归:发消息之后到第一段内容之前的反馈,在真实的归约器上验(Windows WFB1 的 App.tsx applyEnvelope / onStreamChunks 的深开鸿对应)。
// 这里的 reducer-ets.ts / types-ets.ts / turn-items-ets.ts 是 entry 源码的原样拷贝(只改 import 路径),不是以前那种「同构」的双胞胎 ——
// 测的就是编译进应用的那份代码。宿主机跑;设备上没有 tsx。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { toRunEvent, reduce } from './reducer-ets.ts';
import { newChatState, ChatState } from './types-ets.ts';
import { StreamItem } from './stream-items-ets.ts';
import { reduceWait, waitAction, WaitState, STOP_GRACE_MS } from './run-feedback.ts';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const SID = 's1';
const T0 = 1700000000000;

/** 一个会话视图的模拟:发送 = AppStore.sendOptimistic / pushLocalUser 的镜像,其余都走真实归约器。 */
class Sim {
  st: ChatState = newChatState(SID);
  seq: number = 0;
  now: number = T0;
  /** 当前打开的会话('' = 还没打开会话: 别的会话的帧不再被入口处丢弃, 靠归约器里的 inView 挡) */
  current: string = SID;
  send(text: string): string {
    this.st.running = true;
    this.st.queuePosition = 0;
    this.st.lastSentText = text;
    const w: WaitState = { text: text, queued: false, since: this.now };
    this.st.wait = w;
    this.st.queuedId = '';
    const it = new StreamItem();
    it.kind = 'user';
    it.id = `local-${this.st.items.length}`;
    it.text = text;
    it.sent = text;
    this.st.items = this.st.items.concat([it]);
    this.st.lastError = '';
    return it.id;
  }
  /** AppStore.markQueued 的镜像 */
  markQueued(uid: string): void {
    this.st.wait = reduceWait(this.st.wait, waitAction('queued'));
    this.st.queuedId = uid;
  }
  /** 一帧 SSE;返回归约后的事件类型(null = 这帧被丢弃) */
  feed(event: string, data: unknown, session: string = SID): string | null {
    this.seq += 1;
    const ev = toRunEvent({ id: String(this.seq), event, data }, this.current, this.seq);
    if (ev === null) return null;
    this.st = reduce(this.st, ev, this.now);
    return ev.kind;
  }
  /** hmh 信封(payload 摊在顶层, 与内核 sendEnvelope 的形状一致) */
  env(kind: string, payload: object, session: string = SID, runId: string = 'r1'): string | null {
    this.seq += 1;
    return this.feed('hmh', { schemaVersion: 1, eventId: `${kind}-${this.seq}`, kind, runId, sessionId: session, ...payload });
  }
  kinds(): string[] {
    return this.st.items.map((i) => i.kind);
  }
  users(): StreamItem[] {
    return this.st.items.filter((i) => i.kind === 'user');
  }
  last(): StreamItem {
    return this.st.items[this.st.items.length - 1];
  }
}

/* ---------- toRunEvent ---------- */

test('toRunEvent:delta 帧的 kind / k = reasoning → thinking;line → line;没有 / text → delta;其它(reset 之类)不进任何流', () => {
  const of = (data: object, event = 'delta'): object => {
    const ev = toRunEvent({ id: '7', event, data }, SID, 7);
    return ev === null ? { dropped: true } : { kind: ev.kind, eventId: ev.eventId, text: ev.text };
  };
  assert.deepStrictEqual(of({ kind: 'reasoning', chunk: '想', sessionId: SID }), { kind: 'thinking', eventId: 'thinking:7', text: '想' });
  assert.deepStrictEqual(of({ k: 'reasoning', chunk: '想', sessionId: SID }), { kind: 'thinking', eventId: 'thinking:7', text: '想' }, '旧写法 k 也认');
  assert.deepStrictEqual(of({ kind: 'line', chunk: '一行日志', sessionId: SID }), { kind: 'line', eventId: 'line:7', text: '一行日志' });
  assert.deepStrictEqual(of({ k: 'line', chunk: '一行日志', sessionId: SID }), { kind: 'line', eventId: 'line:7', text: '一行日志' });
  assert.deepStrictEqual(of({ kind: 'text', chunk: 'a', sessionId: SID }), { kind: 'delta', eventId: 'delta:7', text: 'a' });
  assert.deepStrictEqual(of({ k: 'text', chunk: 'a', sessionId: SID }), { kind: 'delta', eventId: 'delta:7', text: 'a' });
  assert.deepStrictEqual(of({ chunk: 'a', sessionId: SID }), { kind: 'delta', eventId: 'delta:7', text: 'a' }, '没有 kind / k = 正文');
  assert.deepStrictEqual(of({ kind: '', k: 'reasoning', chunk: 'a', sessionId: SID }), { kind: 'thinking', eventId: 'thinking:7', text: 'a' }, 'kind 是空串时退到 k');
  assert.deepStrictEqual(of({ kind: 'reasoning', k: 'text', chunk: 'a', sessionId: SID }), { kind: 'thinking', eventId: 'thinking:7', text: 'a' }, '两个都有时以 kind 为准(Windows stream-chunk.ts [d.kind, d.k])');
  assert.deepStrictEqual(of({ kind: 'text', k: 'reasoning', chunk: 'a', sessionId: SID }), { kind: 'delta', eventId: 'delta:7', text: 'a' });
  assert.deepStrictEqual(of({ kind: 'reset', chunk: '', sessionId: SID }), { kind: 'ignored', eventId: 'ignored:7', text: '' }, 'reset 不进正文也不进思考');
  assert.deepStrictEqual(of({ kind: 'weird', chunk: 'a', sessionId: SID }), { kind: 'ignored', eventId: 'ignored:7', text: 'a' }, '不认识的类型不进任何流');
  assert.deepStrictEqual(of({ text: '一行日志', sessionId: SID }, 'line'), { kind: 'line', eventId: 'line:7', text: '一行日志' }, '独立的 line 事件照旧');
});

/* ---------- 等待占位 ---------- */

test('等待:发送即进入等待;run.started 回流不改起算点;运行结束就撤下', () => {
  const sim = new Sim();
  sim.send('你好');
  assert.deepStrictEqual(sim.st.wait, { text: '你好', queued: false, since: T0 });
  sim.now = T0 + 120;
  sim.env('run.started', { task: '你好' });
  assert.deepStrictEqual(sim.st.wait, { text: '你好', queued: false, since: T0 }, '回显对得上本窗口那条: 仍在等, 从发送那一刻起算');
  sim.now = T0 + 900;
  sim.env('run.completed', { text: '好', turns: 1, toolUses: 0, usage: { promptTokens: 3, completionTokens: 4 } });
  assert.equal(sim.st.wait, null, '运行结束: 撤下');
});

test('等待:第一段内容到了就撤下 —— 正文 / 思考 / 工具活动 / 审批 / 交付物,任一都算', () => {
  const cases: [string, (sim: Sim) => void][] = [
    ['正文', (sim) => { sim.feed('delta', { kind: 'text', chunk: '答', sessionId: SID }); }],
    ['思考', (sim) => { sim.feed('delta', { kind: 'reasoning', chunk: '想', sessionId: SID }); }],
    ['工具活动', (sim) => { sim.env('tool.started', { name: 'read_file', argsPreview: '{}' }); }],
    ['审批', (sim) => { sim.env('approval.required', { approvalId: 'ap1', tool: 'write_file', argsPreview: '{}', risk: '写文件' }); }],
    ['交付物', (sim) => { sim.env('artifact.created', { artifact: { relPath: 'out.md', title: '结果', kind: 'file' } }); }],
  ];
  for (const [name, step] of cases) {
    const sim = new Sim();
    sim.send('你好');
    sim.env('run.started', { task: '你好' });
    assert.notEqual(sim.st.wait, null, `${name}: 进内容之前在等`);
    step(sim);
    assert.equal(sim.st.wait, null, `${name}: 占位撤下`);
  }
  const empty = new Sim();
  empty.send('你好');
  empty.env('run.started', { task: '你好' });
  empty.feed('delta', { kind: 'text', chunk: '', sessionId: SID });
  assert.notEqual(empty.st.wait, null, '空的正文块不算内容到了');
});

test('等待:不是本窗口发起的运行(手机 / TUI / 网页版在同一会话里发)同样给等待反馈,用户消息回显时才上屏', () => {
  const sim = new Sim();
  sim.now = T0 + 5000;
  sim.env('run.started', { task: '来自手机' });
  assert.deepStrictEqual(sim.st.wait, { text: '来自手机', queued: false, since: T0 + 5000 });
  assert.equal(sim.users().length, 1);
  assert.equal(sim.users()[0].text, '来自手机');
  assert.equal(sim.users()[0].sent, '', '不是本窗口发的: 没有 sent');
});

test('等待:内核把这条任务排了队 —— 前一个运行结束也不撤;轮到它开始才转回等待并从这一刻计时,「排队中」标记去掉', () => {
  const sim = new Sim();
  const uid = sim.send('第二条');
  sim.markQueued(uid);
  assert.deepStrictEqual(sim.st.wait, { text: '第二条', queued: true, since: T0 });
  assert.equal(sim.st.queuedId, uid);
  sim.now = T0 + 2000;
  sim.env('run.completed', { text: '上一个运行的回答' }, SID, 'r0');
  assert.deepStrictEqual(sim.st.wait, { text: '第二条', queued: true, since: T0 }, '排队中收到运行结束(那是前一个运行的): 继续等');
  assert.equal(sim.st.queuedId, uid, '标记还在');
  sim.now = T0 + 9000;
  sim.env('run.started', { task: '第二条' }, SID, 'r1');
  assert.deepStrictEqual(sim.st.wait, { text: '第二条', queued: false, since: T0 + 9000 }, '轮到它了: 转回等待, 已等待秒数从 0 起');
  assert.equal(sim.st.queuedId, '', '排队的那条真正开始了');
  assert.equal(sim.users().length, 1, '用户消息只上屏一次');
});

test('等待:排队中前一个运行失败也不撤(撤的是占位之外的东西, 兜底定时器由 AppStore 设)', () => {
  const sim = new Sim();
  sim.markQueued(sim.send('第二条'));
  sim.env('run.failed', { error: { code: 'UNKNOWN', message: 'Error: boom' } }, SID, 'r0');
  assert.deepStrictEqual(sim.st.wait, { text: '第二条', queued: true, since: T0 });
  assert.equal(sim.last().kind, 'error', '前一个运行的失败卡照常进会话流');
  sim.feed('delta', { kind: 'reasoning', chunk: '', sessionId: SID });
  sim.feed('delta', { kind: 'text', chunk: '', sessionId: SID });
  assert.deepStrictEqual(sim.st.wait, { text: '第二条', queued: true, since: T0 }, '空的思考块 / 正文块不算内容到了');
});

test('等待:排队中开始的是别的运行 → 改成等那个新的运行,不再算排队', () => {
  const sim = new Sim();
  sim.markQueued(sim.send('第二条'));
  sim.now = T0 + 4000;
  sim.env('run.started', { task: '别的任务' }, SID, 'r9');
  assert.deepStrictEqual(sim.st.wait, { text: '别的任务', queued: false, since: T0 + 4000 });
  assert.equal(sim.users().length, 2, '别的任务的回显要上屏');
});

test('等待:轮到自己那条时按「最近一次发送的原文」认(Windows L255 isEchoOf(task, sentRef))—— 条目从会话历史重新加载过(里面没有本窗口发的标记)也一样,回显照常上屏', () => {
  const sim = new Sim();
  sim.markQueued(sim.send('第二条'));
  // 切走再切回 / 重开会话: 条目按会话历史重建, 没有 sent 标记; 最近一次发送的原文还在
  const fromHistory = new StreamItem();
  fromHistory.kind = 'user';
  fromHistory.id = 'from-history';
  fromHistory.text = '第二条';
  sim.st.items = [fromHistory];
  sim.now = T0 + 7000;
  sim.env('run.started', { task: '第二条' }, SID, 'r1');
  assert.deepStrictEqual(sim.st.wait, { text: '第二条', queued: false, since: T0 + 7000 }, '轮到它了: 转回等待, 从这一刻计时');
  assert.equal(sim.st.queuedId, '', '排队标记撤掉: 认的是最近一次发送的原文, 不看那条用户消息还在不在');
  assert.equal(sim.users().length, 2, '历史里的那条不带 sent, 回显认不出来 → 照常上屏(与 Windows findEcho 同一规则)');
  assert.equal(sim.last().sent, '', '回显上屏的那条不是本窗口发的');
  assert.equal(sim.last().text, '第二条');
});

test('等待:别的会话的事件不动当前视图(还没打开会话时才会走到 inView = false 这一支)', () => {
  const sim = new Sim();
  sim.current = '';   // 新建会话、还没切过去: 别的会话的帧会进到归约器
  sim.st.items = [];
  const w: WaitState = { text: '你好', queued: false, since: T0 };
  sim.st.wait = w;
  assert.notEqual(sim.env('run.started', { task: '别处发起的' }, 's-other', 'rx'), null, '这帧进到了归约器');
  assert.strictEqual(sim.st.wait, w, '别的会话的运行开始了: 当前视图的等待状态不动');
  sim.now = T0 + 300;
  sim.env('run.completed', { text: '别处的回答' }, 's-other', 'rx');
  assert.strictEqual(sim.st.wait, w);
  sim.feed('delta', { kind: 'text', chunk: '别处', sessionId: 's-other' });
  sim.feed('delta', { kind: 'reasoning', chunk: '别处的思考', sessionId: 's-other' });
  assert.strictEqual(sim.st.wait, w);
  assert.equal(sim.st.streamBuf, '', '他会话的正文不拼进来');
  assert.deepStrictEqual(sim.kinds(), [], '他会话的条目不进来');
});

/* ---------- 用户消息只上屏一次 ---------- */

test('去重:内核回显的 task 带附件 / 图片前缀也算同一条;本地那条与回显之间隔着别的条目(上一个运行的回答)也认得出', () => {
  const sim = new Sim();
  sim.send('看这张图');
  sim.env('run.completed', { text: '上一个运行的回答' }, SID, 'r0');
  assert.deepStrictEqual(sim.kinds(), ['user', 'assistant', 'turnsum'], '夹在中间的条目');
  sim.env('run.started', { task: '[images: 1]\n看这张图' }, SID, 'r1');
  assert.equal(sim.users().length, 1, '从末尾往前找到本窗口那条, 不重复上屏');
  assert.equal(sim.users()[0].id, 'local-0');
});

test('去重:回显与最近一条本窗口发的消息对不上 = 不是它的回显,照常上屏', () => {
  const sim = new Sim();
  sim.send('看这张图');
  sim.env('run.started', { task: '别的话' }, SID, 'r1');
  assert.equal(sim.users().length, 2);
  assert.equal(sim.users()[1].text, '别的话');
});

/* ---------- 思考块 ---------- */

test('思考块:reasoning 增量接在末尾那块上,不进正文;正文一来就收尾;之后再来的思考另起一块', () => {
  const sim = new Sim();
  sim.send('你好');
  sim.now = T0 + 100;
  sim.feed('delta', { kind: 'reasoning', chunk: '先看看文件', sessionId: SID });
  sim.now = T0 + 400;
  sim.feed('delta', { kind: 'reasoning', chunk: '。\n再想想边界', sessionId: SID });
  assert.deepStrictEqual(sim.kinds(), ['user', 'thinking']);
  assert.equal(sim.st.items[1].text, '先看看文件。\n再想想边界');
  assert.equal(sim.st.items[1].thinkStartedAt, T0 + 100);
  assert.equal(sim.st.items[1].thinkEndedAt, -1, '还在思考');
  assert.equal(sim.st.streamBuf, '', '思考永远不进正文');
  assert.equal(sim.st.streaming, false, '思考期间不算正文在流');
  sim.now = T0 + 900;
  sim.feed('delta', { kind: 'text', chunk: '答案是', sessionId: SID });
  assert.equal(sim.st.items[1].thinkEndedAt, T0 + 900, '正文开始: 思考块到此结束');
  assert.equal(sim.st.streamBuf, '答案是');
  sim.now = T0 + 1000;
  sim.feed('delta', { kind: 'reasoning', chunk: '补充想想', sessionId: SID });
  assert.deepStrictEqual(sim.kinds(), ['user', 'thinking', 'thinking'], '已结束的块后面再来思考 = 另起一块');
  assert.equal(sim.st.items[2].text, '补充想想');
  assert.equal(sim.st.items[2].thinkStartedAt, T0 + 1000);
});

test('思考块:工具活动、审批、运行结束都会给还在进行的思考块收尾', () => {
  const think = (): Sim => {
    const sim = new Sim();
    sim.send('你好');
    sim.now = T0 + 100;
    sim.feed('delta', { kind: 'reasoning', chunk: '想一想', sessionId: SID });
    return sim;
  };
  const tool = think();
  tool.now = T0 + 200;
  tool.env('tool.started', { name: 'read_file', argsPreview: '{}' });
  assert.equal(tool.st.items[1].thinkEndedAt, T0 + 200, '工具活动一到就收尾');
  assert.deepStrictEqual(tool.kinds(), ['user', 'thinking', 'tool']);
  const appr = think();
  appr.now = T0 + 300;
  appr.env('approval.required', { approvalId: 'ap1', tool: 'write_file', argsPreview: '{}', risk: '写文件' });
  assert.equal(appr.st.items[1].thinkEndedAt, T0 + 300, '审批一到就收尾');
  const done = think();
  done.now = T0 + 400;
  done.env('run.completed', { text: '答', turns: 1, toolUses: 0, usage: { promptTokens: 1, completionTokens: 2 } });
  assert.equal(done.st.items[1].thinkEndedAt, T0 + 400);
  assert.deepStrictEqual(done.kinds(), ['user', 'thinking', 'assistant', 'turnsum'], '思考排在回答上方');
  const failed = think();
  failed.now = T0 + 500;
  failed.env('run.failed', { error: { code: 'UNKNOWN', message: 'Error: boom' } });
  assert.equal(failed.st.items[1].thinkEndedAt, T0 + 500);
  assert.deepStrictEqual(failed.kinds(), ['user', 'thinking', 'error'], '运行失败时, 已经发生的思考块留在失败卡上方');
});

/* ---------- 失败卡 ---------- */

test('失败卡:错误码与原话进 failures(信封 payload.error / 旧协议的 error 帧),带会话与运行 id', () => {
  const a = new Sim();
  a.env('run.failed', { error: { code: 'RATE_LIMITED', message: 'HTTP 429 (rate limited)' } }, SID, 'ra');
  assert.equal(a.last().kind, 'error');
  assert.deepStrictEqual(a.last().failures.map((f) => f.code + '|' + f.message), ['RATE_LIMITED|HTTP 429 (rate limited)']);
  assert.equal(a.last().sessionId, SID);
  assert.equal(a.last().runId, 'ra');
  assert.equal(a.last().stopped, false);
  assert.equal(a.st.running, false);
  const c = new Sim();
  c.feed('error', { message: 'something broke', sessionId: SID });
  assert.deepStrictEqual(c.last().failures.map((f) => f.code + '|' + f.message), ['RUNTIME_CRASHED|something broke'], '旧协议 error 帧: 没有错误码 → 按内核给信封定码的规则');
  assert.equal(c.st.lastError, 'something broke');
});

/* ---------- 旧事件名(hmh web 不在 desktop 模式):2026-12-12 在取证机上抓到的真实帧 ---------- */

test('失败卡(旧事件名):运行 id 取这一轮开头 busy 帧给的;错误码按内核的规则;信封缺码照旧 UNKNOWN', () => {
  // 抓到的帧序:busy{task, runId} → line → (约 100 秒) → error{message, sessionId} → error{task child exit …};全程没有 hmh 信封
  const sim = new Sim();
  sim.send('FAKE_FAIL_DOWN');
  sim.feed('busy', { busy: true, task: 'FAKE_FAIL_DOWN', mode: 'ask', fromQueue: false, sessionId: SID, cwd: '/', runId: 'run-mxjsfngw-vi9iig' });
  sim.feed('error', {
    message: 'Error: provider: failed after 6 attempts (http://127.0.0.1:5099/v1): Error: fetch failed socket hang up - the connection was cut mid-response (gateway dropped a long stream or a proxy reset it)',
    sessionId: SID,
  });
  assert.equal(sim.last().kind, 'error');
  assert.equal(sim.last().runId, 'run-mxjsfngw-vi9iig', '溯源行「会话 x · 运行 y」的后半句');
  assert.deepStrictEqual(sim.last().failures.map((f) => f.code), ['RUNTIME_CRASHED'], '连不上 = 内核给信封定的码');
  sim.feed('error', { message: 'task child exit 1: [chat] fetch unavailable (jitless/no-wasm) — using node:http transport', sessionId: SID });
  assert.equal(sim.st.items.filter((i) => i.kind === 'error').length, 1, '第二条(内核子进程的内部警告)并进同一张卡');
  assert.deepStrictEqual(sim.last().failures.map((f) => f.code), ['RUNTIME_CRASHED', 'RUNTIME_CRASHED'], '与 Windows 两帧 run.failed 的码相同');
  assert.equal(sim.last().runId, 'run-mxjsfngw-vi9iig');
  // 密钥无效 / 欠费:内核给的是 AUTH_FAILED
  const auth = new Sim();
  auth.feed('error', { message: 'Error: provider: request failed: HTTP 401 Unauthorized', sessionId: SID });
  assert.deepStrictEqual(auth.last().failures.map((f) => f.code), ['AUTH_FAILED']);
  // 没赶上开头的 busy 帧(重连后只补到失败帧):运行 id 诚实留空, 不编
  const late = new Sim();
  late.feed('error', { message: 'something broke', sessionId: SID });
  assert.equal(late.last().runId, '');
  // hmh 信封照旧:运行 id 与错误码都取帧自己的;信封缺码 = UNKNOWN(Windows App.tsx L322), 不套旧协议的规则
  const env = new Sim();
  env.feed('busy', { busy: true, task: 't', sessionId: SID, runId: 'run-old' });
  env.env('run.failed', { error: {} }, SID, 'run-env');
  assert.deepStrictEqual([env.last().runId, env.last().failures[0].code], ['run-env', 'UNKNOWN']);
  env.env('run.failed', {}, SID, 'run-none');
  assert.deepStrictEqual([env.last().runId, env.last().failures[0].code], ['run-none', 'UNKNOWN'], '信封里连 error 对象都没有: 也是 UNKNOWN(突变对照抓到过这条漏检)');
  env.env('run.failed', { code: 'E_TOP' }, SID, 'run-top');
  assert.deepStrictEqual([env.last().runId, env.last().failures[0].code], ['run-top', 'E_TOP'], '信封顶层带 code 的兼容路径');
  // 旧协议帧自带 code 的老路径不变
  const coded = new Sim();
  coded.feed('error', { message: 'legacy', code: 'E_OLD', sessionId: SID });
  assert.deepStrictEqual(coded.last().failures.map((f) => f.code), ['E_OLD']);
});

test('失败卡:同一运行里接连到来的失败合成一张卡;内核子进程的内部警告即使 runId 为空也并进去;别的运行不并;最多 8 条', () => {
  const sim = new Sim();
  sim.env('run.failed', { error: { code: 'UNKNOWN', message: 'provider: failed after 6 attempts: HTTP 429 (rate limited)' } }, SID, 'r1');
  sim.env('run.failed', { error: { code: 'UNKNOWN', message: 'task child exit 1: [chat] fetch unavailable (jitless/no-wasm) — using node:http transport' } }, SID, '');
  assert.equal(sim.st.items.filter((i) => i.kind === 'error').length, 1, '并成一张');
  assert.equal(sim.last().failures.length, 2);
  sim.env('run.failed', { error: { code: 'UNKNOWN', message: 'Error: second run' } }, SID, 'r9');
  assert.equal(sim.st.items.filter((i) => i.kind === 'error').length, 2, '另一个运行的失败另开一张');
  const capped = new Sim();
  for (let i = 0; i < 10; i += 1) capped.env('run.failed', { error: { code: 'UNKNOWN', message: 'Error: boom' } }, SID, 'r1');
  assert.deepStrictEqual(capped.st.items.filter((i) => i.kind === 'error').map((i) => i.failures.length), [8, 2], '10 条失败: 第一张并满 8 条, 第二张 2 条');
});

test('失败卡:用户点过停止之后 15 秒内这个会话的失败按「已停止」说;内核自己已经说了是停止、超时、别的会话都不算', () => {
  const run = (setup: (sim: Sim) => void, message: string, code = 'UNKNOWN'): boolean => {
    const sim = new Sim();
    setup(sim);
    sim.env('run.failed', { error: { code, message } }, SID, 'r1');
    return sim.last().stopped;
  };
  const stoppedAgo = (ms: number) => (sim: Sim): void => { sim.st.stopSessionId = SID; sim.st.stoppedAt = sim.now - ms; };
  assert.equal(run(stoppedAgo(5000), 'Error: something went wrong'), true, '内核怎么措辞不可知, 以界面的动作为准');
  assert.equal(run(stoppedAgo(5000), 'Task interrupted by user'), false, '内核自己已经说了是停止: 卡片不再另带 stopped');
  assert.equal(run(stoppedAgo(STOP_GRACE_MS), 'Error: something went wrong'), true, '正好 15 秒');
  assert.equal(run(stoppedAgo(STOP_GRACE_MS + 1), 'Error: something went wrong'), false, '过了 15 秒');
  assert.equal(run(stoppedAgo(5000), 'Error: something went wrong', 'CANCELLED'), false, '错误码已经说明是停止');
  const other = (sim: Sim): void => { sim.st.stopSessionId = 's-other'; sim.st.stoppedAt = sim.now - 1000; };
  assert.equal(run(other, 'Error: something went wrong'), false, '别的会话点的停止不算');
  assert.equal(run(() => {}, 'Error: something went wrong'), false, '没点过停止');
});

test('失败卡:别的会话的失败不进当前会话流(运行状态照旧复位, 最后一次错误照旧记)', () => {
  const sim = new Sim();
  sim.current = '';
  sim.st.running = true;
  sim.st.streaming = true;
  sim.env('run.failed', { error: { code: 'UNKNOWN', message: 'Error: elsewhere' } }, 's-other', 'rx');
  assert.equal(sim.st.items.length, 0, '他会话的失败卡不进来');
  assert.equal(sim.st.running, false, '运行状态是全局的, 照旧复位');
  assert.equal(sim.st.streaming, false);
  assert.equal(sim.st.lastError, 'Error: elsewhere');
});

/* ---------- 正文缓冲 ---------- */

test('正文缓冲只留最近 40000 字符(Windows App.tsx L370)', () => {
  const sim = new Sim();
  sim.feed('delta', { kind: 'text', chunk: 'a'.repeat(30000), sessionId: SID });
  sim.feed('delta', { kind: 'text', chunk: 'b'.repeat(20000), sessionId: SID });
  assert.equal(sim.st.streamBuf.length, 40000);
  assert.ok(sim.st.streamBuf.startsWith('a'.repeat(20000)) && sim.st.streamBuf.endsWith('b'.repeat(20000)), '留的是末尾');
});

/* ---------- 既有行为没被改坏 ---------- */

test('既有:工具卡 / 审批决定 / 日志行 / 事件去重照旧', () => {
  const sim = new Sim();
  sim.env('tool.started', { name: 'read_file', argsPreview: '{"path":"a"}' });
  assert.deepStrictEqual(sim.kinds(), ['tool']);
  sim.env('tool.completed', { name: 'read_file', outputPreview: 'ok', isError: false });
  assert.equal(sim.last().outputPreview, 'ok');
  assert.equal(sim.last().isError, false);
  assert.notEqual(sim.last().completedAt, '', '完成时刻回填');
  sim.env('approval.required', { approvalId: 'ap1', tool: 'write_file', argsPreview: '{"path":"b"}', risk: '写文件' });
  assert.equal(sim.last().kind, 'approval');
  sim.env('approval.done', { approvalId: 'ap1', granted: true });
  assert.equal(sim.last().decided, true);
  sim.feed('line', { text: '一行日志', sessionId: SID });
  assert.equal(sim.st.logs.length, 1);
  assert.equal(sim.st.logs[0].text, '一行日志');
  const before = sim.st;
  sim.feed('hmh', { schemaVersion: 1, eventId: 'tool.started-1', kind: 'tool.started', name: 'read_file', argsPreview: '{}', sessionId: SID });
  assert.strictEqual(sim.st, before, '同一个 eventId 再来一次: 整个状态对象原样返回');
});

test('新状态的缺省值:没有等待、没有排队标记、没点过停止', () => {
  const st = newChatState(SID);
  assert.equal(st.wait, null);
  assert.equal(st.queuedId, '');
  assert.equal(st.stopSessionId, '');
  assert.equal(st.stoppedAt, -1);
});

/* ---------- 绑定 ---------- */

test('绑定:tests/reducer-ets.ts 是 core/Reducer.ets 的原样拷贝(只许 import 路径不同)', () => {
  let ets = lf(join(etsDir, 'core', 'Reducer.ets'));
  const map: [string, string][] = [
    ["from '../model/Types'", "from './types-ets.ts'"], ["from '../model/TurnItems'", "from './turn-items-ets.ts'"],
    ["from '../model/StreamItems'", "from './stream-items-ets.ts'"], ["from '../model/RunFeedback'", "from './run-feedback.ts'"], ["from '../model/Failures'", "from './failures.ts'"],
  ];
  for (const [a, b] of map) {
    assert.ok(ets.includes(a), `源码里的 import 变了, 这条规范化规则要跟着改: ${a}`);
    ets = ets.split(a).join(b);
  }
  assert.equal(lf(join(here, 'reducer-ets.ts')), ets);
});

test('绑定:tests/types-ets.ts 是 model/Types.ets 的原样拷贝;tests/turn-items-ets.ts 是 model/TurnItems.ets 的原样拷贝', () => {
  let types = lf(join(etsDir, 'model', 'Types.ets'));
  for (const [a, b] of [["from './TurnItems'", "from './turn-items-ets.ts'"], ["from './StreamItems'", "from './stream-items-ets.ts'"], ["from './RunFeedback'", "from './run-feedback.ts'"]]) {
    assert.ok(types.includes(a), `Types.ets 里的 import 变了: ${a}`);
    types = types.split(a).join(b);
  }
  assert.equal(lf(join(here, 'types-ets.ts')), types);
  assert.equal(lf(join(here, 'turn-items-ets.ts')), lf(join(etsDir, 'model', 'TurnItems.ets')));
});
