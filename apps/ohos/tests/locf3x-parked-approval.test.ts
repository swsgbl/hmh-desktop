// LOC-F3x: 别的会话的审批卡在切过去时要补上(基准 = Windows App.tsx L176 pendingApprovals、L291-292 审批帧一律记进那个会话的名下、
//   L325 / L342 运行结束清掉、L622 openSession 把卡接在历史后面、L949 approve 后清掉)。
//   改前(HEAD 0818bac + LOC-F3u):别的会话的审批帧只为通知接一下, 卡没有留 —— 点「查看」切过去之后视图里没有那张卡;
//   当前会话自己的审批卡切走再切回也没了(每次打开会话都是新的状态)。
//   做法:AppStore 里每个会话一份「留着的归约状态」(parked),审批帧(来的、决定的)一律归进去;那个会话的运行结束、卡被批准或拒绝时清掉;
//   打开一个会话时把它接在后面(startSse → appendParked)。做法同 tests/locf3u-other-session.test.ts:方法原文取出来、转译后在假对象上真跑,
//   归并用 tests/reducer-ets.ts 那份原样拷贝里的真函数。宿主机跑。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { toRunEvent, reduce } from './reducer-ets.ts';
import { newChatState } from './types-ets.ts';
import { StreamItem } from './stream-items-ets.ts';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const store = lf(join(etsDir, 'model', 'AppStore.ets'));
const entry = lf(join(etsDir, 'entryability', 'EntryAbility.ets'));
const noticeSrc = lf(join(etsDir, 'model', 'SessionNotice.ets'));
const i18nSrc = lf(join(etsDir, 'model', 'I18n.ets'));
const TS = { compilerOptions: { target: ts.ScriptTarget.ES2020 } };

function skipString(src: string, i: number, quote: string): number {
  let j = i + 1;
  for (; j < src.length; j++) {
    if (src[j] === '\\') j++;
    else if (src[j] === quote) return j;
  }
  return src.length - 1;
}
function braces(src: string, head: string, file: string, inner: boolean): string {
  const at = src.indexOf(head);
  assert.ok(at >= 0, `${file} 缺 ${head}`);
  assert.equal(src.indexOf(head, at + 1), -1, `${file} 里 ${head} 不止一个`);
  let depth = 0;
  for (let i = src.indexOf('{', at); i < src.length; i++) {
    const ch = src[i];
    const nx = src[i + 1];
    if (ch === '/' && nx === '/') { i = src.indexOf('\n', i); continue; }
    if (ch === '/' && nx === '*') { i = src.indexOf('*/', i) + 1; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { i = skipString(src, i, ch); continue; }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) return inner ? src.slice(src.indexOf('{', at) + 1, i) : src.slice(at, i + 1); }
  }
  throw new Error(`${file} 的 ${head} 没有配平`);
}
const method = (src: string, name: string, file: string): string => braces(src, `\n  private ${name}(`, file, false).slice(1);
const methodAny = (src: string, head: string, file: string): string => braces(src, `\n  ${head}`, file, false).slice(1);
const hits = (src: string, re: RegExp): number => [...src.matchAll(new RegExp(re.source, 'g'))].length;

type Raw = { id: string; event: string; data: object };
type Notice = { kind: string; sessionId: string; tool: string } | null;
type NoticeFn = (raw: Raw, current: string) => Notice;
type ToolFn = (d: Record<string, Object>) => string;
const noticeJs = ts.transpileModule(noticeSrc.replace(/^import [^\n]*\n/m, '').replace(/^export /gm, ''), TS).outputText;
const notice = new Function(`${noticeJs}\nreturn { otherSessionNotice, approvalTool };`)() as { otherSessionNotice: NoticeFn; approvalTool: ToolFn };

const env = (kind: string, sid: string, payload: Record<string, unknown> = {}): Raw => ({
  id: '', event: 'hmh',
  data: { schemaVersion: 1, eventId: `evt-${kind}-${sid}`, sessionId: sid, runId: 'run-1', seq: 1, occurredAt: '2026-12-18T00:00:00.000Z', kind, payload },
});
const frameOf = (r: Raw): { id: string; event: string; data: string } => ({ id: r.id, event: r.event, data: JSON.stringify(r.data) });
const fields = (n: Notice): string[] | null => (n === null ? null : [n.kind, n.sessionId, n.tool]);
const approval = (sid: string): Raw => env('approval.required', sid, { approvalId: 'a1', tool: 'write_file', argsPreview: '{}', risk: 'r' });
const done = (sid: string, granted: boolean): Raw => env('approval.done', sid, { approvalId: 'a1', granted });

type Calls = { notify: [string, string, string][]; toasts: unknown[][]; chats: number };
const words = (key: string): [string, string] => {
  const m = [...i18nSrc.matchAll(new RegExp(`'${key.replace(/\./g, '\\.')}': '([^']*)'`, 'g'))].map((x) => x[1]);
  assert.equal(m.length, 2, `I18n.ets 里 ${key} 应有中英两行`);
  return [m[0], m[1]];
};
const zh: Record<string, string> = { 'toast.approval': words('toast.approval')[0], 'toast.viewSession': words('toast.viewSession')[0] };

const buildStore = (): { self: any; calls: Calls } => {
  const calls: Calls = { notify: [], toasts: [], chats: 0 };
  const js = ts.transpileModule(`class T {\n${method(store, 'handleFrame', 'AppStore.ets')}\n${method(store, 'toastOtherApproval', 'AppStore.ets')}\n${method(store, 'parkFrame', 'AppStore.ets')}\n${method(store, 'appendParked', 'AppStore.ets')}\n${methodAny(store, 'decideApproval(id: string, granted: boolean): void {', 'AppStore.ets')}\n}`, TS).outputText;
  const T = new Function('toRunEvent', 'reduce', 'guardState', 'otherSessionNotice', 'approvalTool', 'toast', 't', 'loc', 'console', 'newChatState', 'StreamItem', `${js}\nreturn T;`)(
    toRunEvent, reduce, (): null => null, notice.otherSessionNotice, notice.approvalTool,
    (...a: unknown[]): void => { calls.toasts.push(a); },
    (k: string): string => zh[k] ?? k,
    (): string => 'zh',
    { info: (): void => {} },
    newChatState,
    StreamItem,
  ) as new () => any;
  const self = new T();
  self.seq = 0;
  self.chat = newChatState('');
  self.serverState = null;
  self.lastRunResult = '';
  self.parked = new Map<string, any>();
  self.publishNotify = (kind: string, name: string, sid: string): Promise<void> => { calls.notify.push([kind, name, sid]); return Promise.resolve(); };
  self.notifyChat = (): void => { calls.chats += 1; };
  self.notifyServer = (): void => {};
  self.cancelQueueFallback = (): void => {};
  self.armQueueFallback = (): void => {};
  self.noteRenameRun = (): void => {};   // LOC-F3v2: 帧处理开头把运行记进改名账本(这里不记)
  return { self, calls };
};
const cards = (self: any, sid: string): any[] => (self.parked.has(sid) ? self.parked.get(sid).items : []).filter((it: any) => it.kind === 'approval');
/** 打开一个会话(startSse 里与新状态相邻的那两步) */
const open = (self: any, sid: string): void => { self.chat = newChatState(sid); self.appendParked(sid); };

test('LOC-F3x 看着会话 A, 会话 B 在等批准 → 卡留在 B 的名下;打开 B 时接在后面', () => {
  const { self, calls } = buildStore();
  self.chat = newChatState('sess-a');
  self.handleFrame(frameOf(approval('sess-b')), 'sess-a');
  assert.equal(cards(self, 'sess-b').length, 1, '留着的归约状态里有一张卡');
  assert.equal(cards(self, 'sess-b')[0].name, 'write_file');
  assert.equal(self.chat.items.length, 0, '当前视图(会话 A)不动');
  open(self, 'sess-b');
  assert.equal(self.chat.items.length, 1, '打开 B: 卡接在后面');
  assert.deepEqual([self.chat.items[0].kind, self.chat.items[0].sessionId, self.chat.items[0].name, self.chat.items[0].decided], ['approval', 'sess-b', 'write_file', null]);
  assert.equal(calls.toasts.length, 1);
});

test('LOC-F3x 当前会话自己的审批卡也留一份:切走再切回它还在', () => {
  const { self } = buildStore();
  self.chat = newChatState('sess-a');
  self.handleFrame(frameOf(approval('sess-a')), 'sess-a');
  assert.equal(self.chat.items.length, 1, '在视图里');
  assert.equal(cards(self, 'sess-a').length, 1, '也留了一份');
  open(self, 'sess-b');
  assert.equal(self.chat.items.length, 0, '切到别的会话: 不带过去');
  open(self, 'sess-a');
  assert.equal(self.chat.items.length, 1, '切回来: 卡还在');
  assert.equal(self.chat.items[0].sessionId, 'sess-a');
});

test('LOC-F3x 没打开会话(空状态)时别的会话在等批准 → 留着的卡恰好一张(上面归过一次, 下面不再归);打开它时接上', () => {
  const { self } = buildStore();
  self.chat = newChatState('');
  self.handleFrame(frameOf(approval('sess-b')), '');
  assert.equal(cards(self, 'sess-b').length, 1, '恰好一张');
  assert.equal(self.chat.items.length, 0, '空状态里没有卡');
  open(self, 'sess-b');
  assert.equal(self.chat.items.length, 1);
});

test('LOC-F3x 批准之后内核又推来审批结果帧 → 不再留下条目(切走再切回不会冒出一张已决定的旧卡);运行结束时没有卡可清也不出错', () => {
  const { self } = buildStore();
  self.chat = newChatState('sess-a');
  self.handleFrame(frameOf(approval('sess-a')), 'sess-a');
  self.decideApproval('evt-approval.required-sess-a', true);
  self.handleFrame(frameOf(done('sess-a', true)), 'sess-a');
  assert.equal(self.parked.has('sess-a'), false, '结果帧没有归出条目 → 不留');
  self.handleFrame(frameOf(env('run.completed', 'sess-a', { text: 'x' })), 'sess-a');
  assert.equal(self.parked.size, 0);
});

test('LOC-F3x 别的会话的审批被决定了(别处批准 / 拒绝)→ 留着的卡标成已决定;不提醒', () => {
  const yes = buildStore();
  yes.self.chat = newChatState('sess-a');
  yes.self.handleFrame(frameOf(approval('sess-b')), 'sess-a');
  yes.self.handleFrame(frameOf(done('sess-b', true)), 'sess-a');
  assert.equal(cards(yes.self, 'sess-b')[0].decided, true);
  assert.deepEqual(yes.calls.toasts.length, 1, '只有来的那一条提示');
  assert.deepEqual(yes.calls.notify, [['approval.required', 'write_file', 'sess-b']], '审批结果不发系统通知');
  const no = buildStore();
  no.self.chat = newChatState('sess-a');
  no.self.handleFrame(frameOf(approval('sess-b')), 'sess-a');
  no.self.handleFrame(frameOf(done('sess-b', false)), 'sess-a');
  assert.equal(cards(no.self, 'sess-b')[0].decided, false);
});

test('LOC-F3x 当前会话自己的审批在别处被决定了(结果帧)→ 视图里与留着的卡都标成已决定;切走再切回看到的也是已决定, 不是还在等', () => {
  const { self } = buildStore();
  self.chat = newChatState('sess-a');
  self.handleFrame(frameOf(approval('sess-a')), 'sess-a');
  self.handleFrame(frameOf(done('sess-a', false)), 'sess-a');
  assert.equal(self.chat.items[0].decided, false, '视图里');
  assert.equal(cards(self, 'sess-a').length, 1, '留着的卡还在(已决定的卡留着, 与视图一致;运行结束才清)');
  assert.equal(cards(self, 'sess-a')[0].decided, false, '留着的');
  open(self, 'sess-b');
  open(self, 'sess-a');
  assert.equal(self.chat.items[0].decided, false, '切回来');
});

test('LOC-F3x 那个会话的运行结束(完成 / 失败)→ 留着的卡清掉(Windows L325 / L342);系统通知照发', () => {
  for (const kind of ['run.completed', 'run.failed']) {
    const { self, calls } = buildStore();
    self.chat = newChatState('sess-a');
    self.handleFrame(frameOf(approval('sess-b')), 'sess-a');
    self.handleFrame(frameOf(env(kind, 'sess-b', { text: 'x' })), 'sess-a');
    assert.equal(self.parked.has('sess-b'), false, `${kind}: 清掉`);
    assert.equal(calls.notify[calls.notify.length - 1][0], kind, `${kind}: 通知照发`);
    open(self, 'sess-b');
    assert.equal(self.chat.items.length, 0, `${kind}: 打开时没有卡`);
  }
  const own = buildStore();
  own.self.chat = newChatState('sess-a');
  own.self.handleFrame(frameOf(approval('sess-a')), 'sess-a');
  own.self.handleFrame(frameOf(env('run.completed', 'sess-a', { text: 'x' })), 'sess-a');
  assert.equal(own.self.parked.has('sess-a'), false, '当前会话自己的运行结束也清掉');
});

test('LOC-F3x 批准或拒绝之后 → 当前会话留着的卡清掉(Windows approve L949);视图里那张标成已决定', () => {
  const { self } = buildStore();
  self.chat = newChatState('sess-a');
  self.handleFrame(frameOf(approval('sess-a')), 'sess-a');
  assert.equal(self.parked.has('sess-a'), true);
  self.decideApproval('evt-approval.required-sess-a', true);
  assert.equal(self.parked.has('sess-a'), false, '留着的清掉');
  assert.equal(self.chat.items[0].decided, true);
});

test('LOC-F3x otherSessionNotice: 审批结果帧也认(信封与旧事件名 approvalDone)', () => {
  assert.deepEqual(fields(notice.otherSessionNotice(done('sess-b', true), 'sess-a')), ['approval.done', 'sess-b', '']);
  assert.deepEqual(fields(notice.otherSessionNotice({ id: '', event: 'approvalDone', data: { sessionId: 'sess-b', name: 'write_file', granted: true } }, 'sess-a')), ['approval.done', 'sess-b', 'write_file']);
  assert.equal(notice.otherSessionNotice(done('sess-a', true), 'sess-a'), null, '当前会话的不归这里管');
});

test('LOC-F3x AppStore.ets: 打开会话时新状态之后紧接着接卡;帧处理里三种情况都走到;字段在', () => {
  assert.equal(hits(store, /this\.chat = newChatState\(sessionId\)\n\s+this\.appendParked\(sessionId\)/), 1, 'startSse');
  assert.ok(store.includes("private parked: Map<string, ChatState> = new Map<string, ChatState>()"), '字段');
  const b = braces(store, '\n  private handleFrame(f: SseFrame, sessionId: string): void {', 'AppStore.ets', true);
  assert.ok(b.includes("if (other.kind === 'approval.required' || other.kind === 'approval.done') {\n        const evOther = toRunEvent(raw, other.sessionId, this.seq)"));
  assert.ok(b.includes('this.parkFrame(evOther)'));
  assert.ok(b.includes('this.parked.delete(other.sessionId)'), '别的会话运行结束 → 清掉');
  assert.ok(b.includes("if (other.kind !== 'approval.done') {\n          this.publishNotify("), '审批结果不发系统通知');
  assert.ok(b.includes("if (other === null) {\n        if (ev.kind === 'approval.required' || ev.kind === 'approval.done') {\n          this.parkFrame(ev)"), '别的会话的在上面归过, 当前会话的在这里留');
  assert.ok(b.includes('this.parked.delete(ev.sessionId)'), '当前会话运行结束 → 清掉');
  const d = braces(store, '\n  decideApproval(id: string, granted: boolean): void {', 'AppStore.ets', true);
  assert.ok(d.includes('this.parked.delete(this.chat.sessionId)'), '批准 / 拒绝后清掉');
  assert.ok(store.includes("StateObj, RawEvent, RunEvent } from '../model/Types'"), '引入 RunEvent');
});

test('LOC-F3x 调试钩子: hmhApprovalOnce 让注入只发生一次(取证时分得清补上的卡)', () => {
  assert.ok(store.includes("private dbgApprovalDone: boolean = false"));
  const h = braces(store, '\n  private injectDebugApproval(sessionId: string): void {', 'AppStore.ets', true);
  assert.ok(h.includes("if (AppStorage.get<boolean>('dbgApprovalOnce') === true && this.dbgApprovalDone) {"));
  assert.ok(h.includes('this.dbgApprovalDone = true'));
  assert.equal(hits(entry, /AppStorage\.setOrCreate\('dbgApprovalOnce', wantParam\(p, 'hmhApprovalOnce'\) === '1'\)/), 1);
});
