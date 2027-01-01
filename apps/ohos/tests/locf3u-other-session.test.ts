// LOC-F3u: 别的会话在等批准 → 带「查看」的提示条;别的会话的审批等待 / 运行结束不再被整个丢掉;提示条动作钮的信号有人监听。
//   基准 = Windows App.tsx L282-303(别的会话的 approval.required → warning 提示条「需要批准:<tool>」带「查看」钮, 默认 4 秒, 点了 openSession(env.sessionId))
//   + electron/main/index.ts notifyEvent L149-165(系统通知不分会话: 审批必弹; 完成 / 失败只在窗口失焦时)。
//   改前(HEAD 2e6ba66): 打开着一个会话时别的会话的帧在 toRunEvent 里被整个丢掉(FIX-17 ②)—— 既没有提示条也没有系统通知;
//   Toast.fireAction 写的信号键 toastAction 没有人监听(c150385 删了 onToastReq, 分支却搬进读 tbReq 的 onTbReq)—— 检查更新提示条的「打开发布页」点了没反应;
//   审批通知的正文取 ev.name(信封的键是 tool)→ 恒为「操作」。
//   AppStore / Toast / Index 都带着 ArkUI 的东西, 宿主机跑不了: 这份测试把用到的方法原文取出来、转译后在假对象上真跑(做法同 tests/locf3s-toast-kinds.test.ts),
//   帧的归并用 tests/reducer-ets.ts 那份原样拷贝里的真 toRunEvent / reduce;model/SessionNotice.ets 整份转译后真跑。宿主机跑。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { toRunEvent, reduce } from './reducer-ets.ts';
import { newChatState } from './types-ets.ts';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const store = lf(join(etsDir, 'model', 'AppStore.ets'));
const toastSrc = lf(join(etsDir, 'components', 'Toast.ets'));
const index = lf(join(etsDir, 'pages', 'Index.ets'));
const entry = lf(join(etsDir, 'entryability', 'EntryAbility.ets'));
const noticeSrc = lf(join(etsDir, 'model', 'SessionNotice.ets'));
const i18nSrc = lf(join(etsDir, 'model', 'I18n.ets'));
const TS = { compilerOptions: { target: ts.ScriptTarget.ES2020 } };

/** 跳过一个字符串(从引号起到配对的引号止;反斜杠转义的不算) */
function skipString(src: string, i: number, quote: string): number {
  let j = i + 1;
  for (; j < src.length; j++) {
    if (src[j] === '\\') j++;
    else if (src[j] === quote) return j;
  }
  return src.length - 1;
}
/** 从 head(恰好一次)后的第一个 `{` 到配平的 `}`: inner = 只取里面的, 否则从 head 起整块 */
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
/** 取出类 / struct 里的一个方法(从行首的 `  private name(` 到配平的 `}`) */
const method = (src: string, name: string, file: string): string => braces(src, `\n  private ${name}(`, file, false).slice(1);
const hits = (src: string, re: RegExp): number => [...src.matchAll(new RegExp(re.source, 'g'))].length;

// ---------- model/SessionNotice.ets: 整份转译后真跑 ----------
type Raw = { id: string; event: string; data: object };
type Notice = { kind: string; sessionId: string; tool: string } | null;
type NoticeFn = (raw: Raw, current: string) => Notice;
type ToolFn = (d: Record<string, Object>) => string;
const noticeJs = ts.transpileModule(noticeSrc.replace(/^import [^\n]*\n/m, '').replace(/^export /gm, ''), TS).outputText;
const notice = new Function(`${noticeJs}\nreturn { otherSessionNotice, approvalTool };`)() as { otherSessionNotice: NoticeFn; approvalTool: ToolFn };

/** hmh 信封。handleFrame 收到的是 data 已解析的 RawEvent(otherSessionNotice 也吃这种);SseFrame 的 data 是 JSON 字符串 → 用 frameOf */
const env = (kind: string, sid: string, payload: Record<string, unknown> = {}): Raw => ({
  id: '', event: 'hmh',
  data: { schemaVersion: 1, eventId: 'evt-1', sessionId: sid, runId: 'run-1', seq: 1, occurredAt: '2026-12-18T00:00:00.000Z', kind, payload },
});
const frameOf = (r: Raw): { id: string; event: string; data: string } => ({ id: r.id, event: r.event, data: JSON.stringify(r.data) });
const fields = (n: Notice): string[] | null => (n === null ? null : [n.kind, n.sessionId, n.tool]);

test('LOC-F3u otherSessionNotice: 别的会话的审批等待 / 运行完成 / 运行失败认得出来(信封)', () => {
  assert.deepEqual(fields(notice.otherSessionNotice(env('approval.required', 'sess-b', { approvalId: 'a1', tool: 'write_file' }), 'sess-a')), ['approval.required', 'sess-b', 'write_file']);
  assert.deepEqual(fields(notice.otherSessionNotice(env('run.completed', 'sess-b', { text: 'done' }), 'sess-a')), ['run.completed', 'sess-b', '']);
  assert.deepEqual(fields(notice.otherSessionNotice(env('run.failed', 'sess-b'), 'sess-a')), ['run.failed', 'sess-b', '']);
});

test('LOC-F3u otherSessionNotice: 旧事件名的三类也认得(approvalReq / final / error)', () => {
  const old = (event: string, data: Record<string, unknown>): Raw => ({ id: '', event, data });
  assert.deepEqual(fields(notice.otherSessionNotice(old('approvalReq', { sessionId: 'sess-b', name: 'run_command' }), 'sess-a')), ['approval.required', 'sess-b', 'run_command']);
  assert.deepEqual(fields(notice.otherSessionNotice(old('final', { sessionId: 'sess-b', text: 'ok' }), 'sess-a')), ['run.completed', 'sess-b', '']);
  assert.deepEqual(fields(notice.otherSessionNotice(old('error', { sessionId: 'sess-b', message: 'x' }), 'sess-a')), ['run.failed', 'sess-b', '']);
});

test('LOC-F3u otherSessionNotice: 当前会话的、没带会话号的、别的种类的 → null', () => {
  assert.equal(notice.otherSessionNotice(env('approval.required', 'sess-a', { tool: 'write_file' }), 'sess-a'), null, '当前会话的审批');
  assert.equal(notice.otherSessionNotice(env('run.completed', 'sess-a'), 'sess-a'), null, '当前会话的完成');
  assert.equal(notice.otherSessionNotice({ id: '', event: 'hmh', data: { kind: 'approval.required', payload: { tool: 'write_file' } } }, 'sess-a'), null, '没带会话号(旧协议的全局事件)');
  for (const k of ['delta', 'line', 'tool.started', 'tool.completed', 'artifact.created', 'queued', 'state', 'run.started']) {
    assert.equal(notice.otherSessionNotice(env(k, 'sess-b'), 'sess-a'), null, `别的种类的 ${k}`);
  }
  assert.equal(notice.otherSessionNotice(env('no-such-kind', 'sess-b'), 'sess-a'), null, '信封里不认识的种类');
  assert.equal(notice.otherSessionNotice({ id: '', event: 'hmh', data: {} }, 'sess-a'), null, '信封里没有种类');
  assert.equal(notice.otherSessionNotice({ id: '', event: 'busy', data: { sessionId: 'sess-b', busy: true } }, 'sess-a'), null, 'busy');
  assert.equal(notice.otherSessionNotice({ id: '', event: 'hello', data: { sessionId: 'sess-b' } }, 'sess-a'), null, 'hello');
});

test('LOC-F3u otherSessionNotice: 没打开会话时, 别的会话的这三类也算(Windows 没有当前会话时同样弹提示条)', () => {
  assert.equal(notice.otherSessionNotice(env('approval.required', 'sess-b', { tool: 'write_file' }), '')?.sessionId, 'sess-b');
  assert.equal(notice.otherSessionNotice(env('run.completed', 'sess-b'), '')?.kind, 'run.completed');
  assert.equal(notice.otherSessionNotice(env('run.failed', 'sess-b'), '')?.kind, 'run.failed');
});

test('LOC-F3u approvalTool: 信封 payload.tool → 顶层 tool → payload.name → 顶层 name(审批通知与提示条都带工具名)', () => {
  const p = (o: Record<string, unknown>): Record<string, Object> => o;
  assert.equal(notice.approvalTool(p({ payload: { tool: 'write_file', name: 'n' }, tool: 't', name: 'm' })), 'write_file');
  assert.equal(notice.approvalTool(p({ tool: 't', name: 'm' })), 't');
  assert.equal(notice.approvalTool(p({ payload: { name: 'n' }, name: 'm' })), 'n');
  assert.equal(notice.approvalTool(p({ payload: { argsPreview: '{}' }, name: 'm' })), 'm', '信封里没有 name 时退到顶层的 name');
  assert.equal(notice.approvalTool(p({ name: 'm' })), 'm');
  assert.equal(notice.approvalTool(p({ payload: { tool: 42 } })), '', '不是字符串的不算');
  assert.equal(notice.approvalTool(p({})), '');
});

// ---------- AppStore.handleFrame + toastOtherApproval: 在假对象上真跑(帧的归并用真的 toRunEvent / reduce) ----------
type Calls = { notify: [string, string, string][]; toasts: unknown[][]; chats: number };
const words = (key: string): [string, string] => {
  const m = [...i18nSrc.matchAll(new RegExp(`'${key.replace(/\./g, '\\.')}': '([^']*)'`, 'g'))].map((x) => x[1]);
  assert.equal(m.length, 2, `I18n.ets 里 ${key} 应有中英两行`);
  return [m[0], m[1]];
};
const zh: Record<string, string> = { 'toast.approval': words('toast.approval')[0], 'toast.viewSession': words('toast.viewSession')[0] };
const en: Record<string, string> = { 'toast.approval': words('toast.approval')[1], 'toast.viewSession': words('toast.viewSession')[1] };

type Frame = { id: string; event: string; data: string };
const buildStore = (locale: 'zh' | 'en' = 'zh'): { self: any; calls: Calls } => {
  const calls: Calls = { notify: [], toasts: [], chats: 0 };
  const js = ts.transpileModule(`class T {\n${method(store, 'handleFrame', 'AppStore.ets')}\n${method(store, 'toastOtherApproval', 'AppStore.ets')}\n${method(store, 'parkFrame', 'AppStore.ets')}\n${method(store, 'appendParked', 'AppStore.ets')}\n}`, TS).outputText;
  const T = new Function('toRunEvent', 'reduce', 'guardState', 'otherSessionNotice', 'approvalTool', 'toast', 't', 'loc', 'console', 'newChatState', `${js}\nreturn T;`)(
    toRunEvent, reduce, (): null => null, notice.otherSessionNotice, notice.approvalTool,
    (...a: unknown[]): void => { calls.toasts.push(a); },
    (k: string, l: string): string => (l === 'en' ? en : zh)[k] ?? k,
    (): string => locale,
    { info: (): void => {} },
    newChatState,
  ) as new () => any;
  const self = new T();
  self.parked = new Map<string, any>();   // LOC-F3x: handleFrame 现在会把审批帧归进「留着的」状态
  self.seq = 0;
  self.chat = newChatState('');
  self.serverState = null;
  self.lastRunResult = '';
  self.publishNotify = (kind: string, name: string, sid: string): Promise<void> => { calls.notify.push([kind, name, sid]); return Promise.resolve(); };
  self.notifyChat = (): void => { calls.chats += 1; };
  self.notifyServer = (): void => {};
  self.cancelQueueFallback = (): void => {};
  self.armQueueFallback = (): void => {};
  self.noteRenameRun = (): void => {};   // LOC-F3v2: 帧处理开头把运行记进改名账本(这里不记)
  return { self, calls };
};

test('LOC-F3u 改前的缺口还在归并器里: 打开着一个会话时, 别的会话的审批帧被 toRunEvent 丢掉(所以 handleFrame 得先接住)', () => {
  assert.equal(toRunEvent(env('approval.required', 'sess-b', { tool: 'write_file' }), 'sess-a', 1), null);
});

test('LOC-F3u 看着会话 A, 会话 B 在等批准 → 系统通知必弹 + warning 提示条「需要批准:write_file」带「查看」, 4 秒;当前视图不动', () => {
  const { self, calls } = buildStore();
  self.chat = newChatState('sess-a');
  const before = self.chat;
  self.handleFrame(frameOf(env('approval.required', 'sess-b', { approvalId: 'a1', tool: 'write_file', argsPreview: '{}', risk: 'r' })), 'sess-a');
  assert.deepEqual(calls.notify, [['approval.required', 'write_file', 'sess-b']], '系统通知:种类、工具名、会话号');
  assert.deepEqual(calls.toasts, [['需要批准:write_file', 'warning', 4000, '查看', 'toastOpenSession', 'sess-b']], '提示条:文字、种类、时长、钮文案、信号键、带的会话号');
  assert.equal(calls.chats, 0, '别的会话的帧不归并进当前视图');
  assert.equal(self.chat, before, '会话状态原样');
});

test('LOC-F3u 英文界面: Approval needed: write_file, 钮 View', () => {
  const { self, calls } = buildStore('en');
  self.chat = newChatState('sess-a');
  self.handleFrame(frameOf(env('approval.required', 'sess-b', { tool: 'write_file' })), 'sess-a');
  assert.deepEqual(calls.toasts, [['Approval needed: write_file', 'warning', 4000, 'View', 'toastOpenSession', 'sess-b']]);
  assert.equal(zh['toast.viewSession'], '查看');
});

test('LOC-F3u 看着会话 A, 会话 B 跑完 / 失败 → 只发系统通知(前台不弹由 notifyPlan 管), 不弹提示条', () => {
  const done = buildStore();
  done.self.chat = newChatState('sess-a');
  done.self.handleFrame(frameOf(env('run.completed', 'sess-b', { text: 'done' })), 'sess-a');
  assert.deepEqual(done.calls.notify, [['run.completed', '', 'sess-b']]);
  assert.deepEqual(done.calls.toasts, []);
  assert.equal(done.calls.chats, 0);
  const failed = buildStore();
  failed.self.chat = newChatState('sess-a');
  failed.self.handleFrame(frameOf(env('run.failed', 'sess-b', { message: 'boom' })), 'sess-a');
  assert.deepEqual(failed.calls.notify, [['run.failed', '', 'sess-b']]);
  assert.deepEqual(failed.calls.toasts, []);
});

test('LOC-F3u 当前会话自己的审批: 卡进视图, 系统通知带工具名(改前恒为「操作」), 不弹提示条', () => {
  const { self, calls } = buildStore();
  self.chat = newChatState('sess-a');
  self.handleFrame(frameOf(env('approval.required', 'sess-a', { approvalId: 'a1', tool: 'write_file', argsPreview: '{}', risk: 'r' })), 'sess-a');
  assert.deepEqual(calls.notify, [['approval.required', 'write_file', '']]);
  assert.deepEqual(calls.toasts, [], '当前会话的审批有卡, 不另弹提示条(Windows 同)');
  assert.equal(self.chat.items.length, 1);
  assert.equal(self.chat.items[0].kind, 'approval');
});

test('LOC-F3u 没打开会话(空状态), 会话 B 在等批准 → 也弹提示条(Windows 没有当前会话时走同一个 else);系统通知只发一次;完成 / 失败的通知带帧自己的会话号', () => {
  const { self, calls } = buildStore();
  self.chat = newChatState('');
  self.handleFrame(frameOf(env('approval.required', 'sess-b', { tool: 'write_file' })), '');
  assert.equal(calls.toasts.length, 1);
  assert.deepEqual(calls.notify, [['approval.required', 'write_file', '']]);
  assert.equal(self.chat.items.length, 0, '别的会话的卡不进空状态');
  const run = buildStore();
  run.self.chat = newChatState('');
  run.self.handleFrame(frameOf(env('run.completed', 'sess-b', { text: 'done' })), '');
  assert.deepEqual(run.calls.notify, [['run.completed', '', 'sess-b']], '会话号取帧上的, 不取连接的(改前是空串)');
  assert.deepEqual(run.calls.toasts, []);
});

test('LOC-F3u 别的会话的别的帧(增量、工具开始)什么都不发;旧事件名的审批帧工具名退到 name', () => {
  const quiet = buildStore();
  quiet.self.chat = newChatState('sess-a');
  quiet.self.handleFrame(frameOf(env('delta', 'sess-b', { chunk: 'x' })), 'sess-a');
  quiet.self.handleFrame(frameOf(env('tool.started', 'sess-b', { name: 'read_file' })), 'sess-a');
  assert.deepEqual(quiet.calls.notify, []);
  assert.deepEqual(quiet.calls.toasts, []);
  assert.equal(quiet.calls.chats, 0);
  const old = buildStore();
  old.self.chat = newChatState('sess-a');
  old.self.handleFrame({ id: '', event: 'approvalReq', data: JSON.stringify({ sessionId: 'sess-b', name: 'run_command' }) }, 'sess-a');
  assert.deepEqual(old.calls.toasts, [['需要批准:run_command', 'warning', 4000, '查看', 'toastOpenSession', 'sess-b']]);
  assert.deepEqual(old.calls.notify, [['approval.required', 'run_command', 'sess-b']]);
});

test('LOC-F3u 坏帧不抛:别的会话的审批帧 JSON 坏了 → 什么也不发', () => {
  const { self, calls } = buildStore();
  self.chat = newChatState('sess-a');
  const bad: Frame = { id: '', event: 'hmh', data: '{not json' };
  self.handleFrame(bad, 'sess-a');
  assert.deepEqual(calls.notify, []);
  assert.deepEqual(calls.toasts, []);
});

test('LOC-F3u AppStore.ets: handleFrame 最前面先问别的会话;引入的两样都在;调试钩子带 hmhApprovalOther', () => {
  const b = braces(store, '\n  private handleFrame(f: SseFrame, sessionId: string): void {', 'AppStore.ets', true);
  assert.ok(b.indexOf('const other = otherSessionNotice(raw, sessionId)') >= 0);
  assert.ok(b.indexOf('const other = otherSessionNotice(raw, sessionId)') < b.indexOf('const ev = toRunEvent(raw, sessionId, this.seq)'), '先问, 再归并');
  assert.ok(b.includes("if (other.kind === 'approval.required') {\n        this.toastOtherApproval(other)\n      }"));
  assert.ok(b.includes("if (sessionId !== '') {\n        if (other.kind !== 'approval.done') {\n          this.publishNotify("), '打开着会话时才在这里发系统通知');
  assert.ok(b.includes("if (other.kind !== 'approval.done') {"), '审批结果帧不发系统通知(LOC-F3x)');
  assert.equal(b.includes("ev.kind === 'approval.required' ? ev.name : ''"), false, '旧的按 ev.name 发审批通知的写法没了');
  assert.ok(b.includes("approvalTool(data) : '', sid)"));
  assert.ok(b.includes("const sid = ev.kind === 'approval.required' ? '' : ev.sessionId"));
  assert.ok(store.includes("import { otherSessionNotice, OtherSessionNotice, approvalTool } from './SessionNotice'"));
  assert.ok(store.includes("import { toast } from '../components/Toast'"));
  assert.ok(store.includes("'sessionId': other !== '' ? other : sessionId,"), '调试钩子');
  assert.ok(store.includes("const other = AppStorage.get<string>('dbgApprovalOther') ?? ''"));
  assert.equal(hits(store, /const other = otherSessionNotice\(raw, sessionId\)/), 1);
});

test('LOC-F3u EntryAbility.ets: 调试参数 hmhApprovalOther 进 AppStorage', () => {
  assert.equal(hits(entry, /AppStorage\.setOrCreate\('dbgApprovalOther', wantParam\(p, 'hmhApprovalOther'\)\)/), 1);
});

// ---------- components/Toast.ets: toast() 与 fireAction 真跑 ----------
type Storage = { map: Map<string, unknown>; setOrCreate: (k: string, v: unknown) => void; get: (k: string) => unknown };
const mkStorage = (): Storage => {
  const map = new Map<string, unknown>();
  return { map, setOrCreate: (k, v) => { map.set(k, v); }, get: (k) => map.get(k) };
};
const toastJs = ts.transpileModule(`${braces(toastSrc, 'export class ToastItem {', 'Toast.ets', false).slice('export '.length)}\nfunction ${braces(toastSrc, 'export function toast(', 'Toast.ets', false).slice('export function '.length)}\nclass S {\n${method(toastSrc, 'fireAction', 'Toast.ets')}\n}`, TS).outputText;
const mkToast = (s: Storage): any => new Function('AppStorage', `${toastJs}\nreturn { toast, ToastItem, S };`)(s);

test('LOC-F3u Toast.toast(): 第六个参数(actionArg)随提示条发布', () => {
  const s = mkStorage();
  s.map.set('toastRev', 4);
  const m = mkToast(s);
  m.toast('需要批准:write_file', 'warning', 4000, '查看', 'toastOpenSession', 'sess-b');
  const it = JSON.parse(String(s.map.get('toastReq')));
  assert.deepEqual([it.text, it.kind, it.durationMs, it.action, it.actionReq, it.actionArg], ['需要批准:write_file', 'warning', 4000, '查看', 'toastOpenSession', 'sess-b']);
  assert.equal(s.map.get('toastRev'), 5);
  m.toast('只有文字');
  const plain = JSON.parse(String(s.map.get('toastReq')));
  assert.deepEqual([plain.kind, plain.durationMs, plain.action, plain.actionReq, plain.actionArg], ['info', 4000, '', '', '']);
});

test('LOC-F3u Toast.fireAction(): 带参数就写参数, 不带参数写 toast-action(检查更新那条的老约定);点完就收', () => {
  const s = mkStorage();
  const m = mkToast(s);
  const st = new m.S();
  const gone: number[] = [];
  st.dismiss = (id: number): void => { gone.push(id); };
  const a = new m.ToastItem();
  a.id = 7;
  a.actionReq = 'toastOpenSession';
  a.actionArg = 'sess-b';
  st.fireAction(a);
  assert.equal(s.map.get('toastOpenSession'), 'sess-b');
  assert.deepEqual(gone, [7]);
  const b = new m.ToastItem();
  b.id = 8;
  b.actionReq = 'toastAction';
  st.fireAction(b);
  assert.equal(s.map.get('toastAction'), 'toast-action');
  assert.deepEqual(gone, [7, 8]);
  const c = new m.ToastItem();
  c.id = 9;
  st.fireAction(c);
  assert.equal(s.map.size, 2, '没有动作钮的提示条点不到这里;真的点了也不写任何键');
});

test('LOC-F3u Toast.ets: 读提示条时把 actionArg 读回来', () => {
  assert.ok(toastSrc.includes("const aa = o['actionArg']\n        if (typeof aa === 'string') {\n          n.actionArg = aa as string\n        }"));
  assert.ok(toastSrc.includes("actionReq: string = '', actionArg: string = ''): void {"));
  assert.ok(toastSrc.includes('  it.actionArg = actionArg\n'));
  assert.ok(toastSrc.includes("actionArg: string = ''"), '字段');
});

// ---------- pages/Index.ets: 两个动作键的处理真跑 ----------
// OUPD1(2026-12-31)起检查更新不再用带动作的提示条(有新版 = 弹「复制安装命令」的对话框), Index.ets 里没有 onToastAction 了;
// 「打开发布页」挪成对话框上的一个钮(onUpdOpenRelease)。WinEnv / releasePageUrl 是模块里的, 转译出来的类里要用就当参数喂进去
const indexJs = ts.transpileModule(`class I {\n${method(index, 'onUpdOpenRelease', 'Index.ets')}\n${method(index, 'onToastOpenSession', 'Index.ets')}\n}`, TS).outputText;
const mkIndex = (s: Storage, winEnv: unknown = { ctx: null }, releasePage: (repo: string) => string = () => ''): any =>
  new Function('AppStorage', 'WinEnv', 'releasePageUrl', `${indexJs}\nreturn I;`)(s, winEnv, releasePage);

test('LOC-F3u Index.onUpdOpenRelease(): 更新对话框的「打开发布页」钮 → 系统浏览器打开这次命中的发布源的发布页, 对话框关掉;拿不到上下文就只关对话框', async () => {
  const s = mkStorage();
  const self = new (mkIndex(s))();
  self.updRepo = 'github';
  self.updOpen = true;
  self.onUpdOpenRelease();
  assert.equal(self.updOpen, false, '没有上下文(拿不到系统浏览器)就什么都不开, 对话框照样关');
  const links: string[] = [];
  const self2 = new (mkIndex(s, { ctx: { openLink: (u: string): Promise<void> => { links.push(u); return Promise.resolve(); } } }, (repo: string): string => 'PAGE:' + repo))();
  self2.updRepo = 'atomgit';
  self2.updOpen = true;
  self2.onUpdOpenRelease();
  assert.deepEqual(links, ['PAGE:atomgit'], '地址按发布源取(releasePageUrl(updRepo))');
  assert.equal(self2.updOpen, false);
  // 打开发布页失败(没有浏览器 / 被拒): 只记一行警告, 不抛
  const self3 = new (mkIndex(s, { ctx: { openLink: (): Promise<void> => Promise.reject(new Error('no browser')) } }, (repo: string): string => 'PAGE:' + repo))();
  self3.updRepo = 'github';
  self3.onUpdOpenRelease();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(self3.updOpen, false);
});

test('LOC-F3u Index.onToastOpenSession(): 审批提示条点「查看」→ 切到那个会话(与侧栏点行同一条路), 窄窗抽屉收起, 键清空', () => {
  const s = mkStorage();
  s.map.set('openSessionRev', 3);
  const self = new (mkIndex(s))();
  const sse: string[] = [];
  self.store = { startSse: (id: string): void => { sse.push(id); } };
  self.activeId = 'sess-a';
  self.drawerOpen = true;
  self.toastOpenSession = 'sess-b';
  self.onToastOpenSession();
  assert.equal(self.activeId, 'sess-b');
  assert.deepEqual(sse, ['sess-b']);
  assert.equal(self.drawerOpen, false, '窄窗下抽屉收起');
  assert.equal(s.map.get('openSessionReq'), 'sess-b');
  assert.equal(s.map.get('openSessionRev'), 4);
  assert.equal(s.map.get('toastOpenSession'), '', '处理完把键清空: 同一个会话再来一条提示才会再触发');
});

test('LOC-F3u Index.onToastOpenSession(): 键是空的(不是点钮写进来的)什么都不做;宽窗不动抽屉', () => {
  const s = mkStorage();
  const self = new (mkIndex(s))();
  const sse: string[] = [];
  self.store = { startSse: (id: string): void => { sse.push(id); } };
  self.activeId = 'sess-a';
  self.drawerOpen = false;
  self.toastOpenSession = '';
  self.onToastOpenSession();
  assert.equal(self.activeId, 'sess-a');
  assert.deepEqual(sse, []);
  assert.equal(s.map.has('openSessionReq'), false);
  self.toastOpenSession = 'sess-c';
  self.onToastOpenSession();
  assert.equal(self.activeId, 'sess-c');
  assert.equal(self.drawerOpen, false, '宽窗本来就没开抽屉');
});

test('LOC-F3u Index.ets: 审批那条的动作键挂着监听;onTbReq 里那条死分支没了;OUPD1 起检查更新不再有带动作的提示条(没有 toastAction 这个键, 也没有带动作的 toast())', () => {
  assert.equal(hits(index, /@StorageProp\('toastAction'\) @Watch\('onToastAction'\) toastAction: string = ''/), 0, 'OUPD1(2026-12-31): 有新版 = 弹对话框, 这个键连同监听一起删了');
  assert.equal(hits(index, /@StorageProp\('toastOpenSession'\) @Watch\('onToastOpenSession'\) toastOpenSession: string = ''/), 1);
  assert.equal(index.includes("if (k === 'toastAction')"), false, 'onTbReq 读的是 tbReq, 永远等不到 toastAction');
  assert.equal(hits(index, /this\.L\('tb\.updateOpenBtn'\), 'toastAction'\)/), 0, '检查更新提示条没了');
  assert.equal(hits(index, /toast\(text, 'info', 4000, action, actionReq\)/), 0, 'Index.ets 里不再有带动作的提示条(Toast.ets 那一层照旧支持)');
});

test('LOC-F3u 词条与 Windows 逐字相同(App.tsx L477-478 / L1055-1056)', () => {
  assert.equal(zh['toast.approval'], '需要批准:{tool}');
  assert.equal(zh['toast.viewSession'], '查看');
  assert.equal(en['toast.approval'], 'Approval needed: {tool}');
  assert.equal(en['toast.viewSession'], 'View');
});
