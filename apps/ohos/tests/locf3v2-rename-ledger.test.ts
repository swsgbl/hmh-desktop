// LOC-F3v2: 改名对账(照 Windows NARROW5 + NARROW6 的最终规则抄;规则出处在 model/RenameDefer.ets,Windows 那边是
//   apps/desktop/renderer/src/rename-reconcile.ts 与 App.tsx 的五处接线)。
//   内核里还没有的会话改了名(404),不按线程号再发 —— 内核从不保存调用方的线程号(它到第一句话发出后才建自己的记录, 记录号是它自己的)。
//   而是:记下每个线程的第一个回合(首句话、起始、结束);待补存的改名 ∧ 第一个回合完整时拿会话列表来比,恰好一条对得上才按那一行的记录号改名。
//   三个时机:第一个回合结束时;每次列表刷新拿到结果之后;改名回 404 的那一刻(第一个回合已经完整才对)。
//   深开鸿多一条:帧在 handleFrame 里、归约之前就交给账本(别的会话的帧归约会丢);hmh 信封用 occurredAt,
//   旧事件名的帧(hmh web start 起的内核只发这些, 没有时刻)用收到那一刻的本机时钟。
// 做法:RenameDefer.ets 整份转译后真跑(纯函数 + 账本, 三个外部动作换成假的);AppStore 的方法原文取出来在假对象上真跑
//   (帧处理 / 改名请求 / 对账用的列表与改名);Sidebar 的 refresh / loadMore 原文真跑;原样拷贝逐字节绑定。宿主机跑。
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
const deferFile = join(etsDir, 'model', 'RenameDefer.ets');
const copyFile = join(here, 'rename-defer-ets.ts');
const deferSrc = lf(deferFile);
const copySrc = lf(copyFile);
const store = lf(join(etsDir, 'model', 'AppStore.ets'));
const side = lf(join(etsDir, 'pages', 'Sidebar.ets'));
const listSrc = lf(join(etsDir, 'model', 'SessionList.ets'));
const apiSrc = lf(join(etsDir, 'net', 'ApiClient.ets'));
const guardsSrc = lf(join(etsDir, 'model', 'Guards.ets'));
const noticeSrc = lf(join(etsDir, 'model', 'SessionNotice.ets'));
const TS = { compilerOptions: { target: ts.ScriptTarget.ES2020 } };
const hits = (src: string, re: RegExp): number => [...src.matchAll(new RegExp(re.source, 'g'))].length;

function skipString(src: string, i: number, quote: string): number {
  let j = i + 1;
  for (; j < src.length; j++) {
    if (src[j] === '\\') j++;
    else if (src[j] === quote) return j;
  }
  return src.length - 1;
}
function braces(src: string, head: string, file: string): string {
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
    else if (ch === '}') { depth--; if (depth === 0) return src.slice(at, i + 1); }
  }
  throw new Error(`${file} 的 ${head} 没有配平`);
}
const method = (src: string, name: string, file: string): string => braces(src, `\n  private ${name}(`, file, false).slice(1);
/** 私有异步方法 */
const methodAsync = (src: string, name: string, file: string): string => braces(src, `\n  private async ${name}(`, file, false).slice(1);
/** 公开方法:按签名(第一行)找 */
const methodPub = (src: string, sig: string, file: string): string => braces(src, `\n  ${sig}`, file, false).slice(1);
const fnText = (src: string, head: string, file: string): string => braces(src, head, file).replace(/^export /, '');
const whole = (src: string): string => ts.transpileModule(src.replace(/^import [^\n]*\n/gm, '').replace(/^export /gm, ''), TS).outputText;
const settle = async (n = 6): Promise<void> => { for (let i = 0; i < n; i++) await new Promise<void>((r) => setTimeout(r, 0)); };

// ---- 夹具的类型 ----
type Row = { id: string; title: string; task: string; outcome: string; turns: number; toolUses: number; time: string; cwd: string; branch: string; createdAt: string; updatedAt: string };

// ---- model/RenameDefer.ets 整份 ----
const M = new Function(`${whole(deferSrc)}
return { RENAME_SLACK_MS, renameReady, pickRenamedRecord, noteFirstRunStarted, noteFirstRunEnded, RenameLedger, PendingRename, FirstRun, RenameOutcome, RenameBody };`)() as {
  RENAME_SLACK_MS: number;
  renameReady: (pending: any | null, first: any | null) => boolean;
  pickRenamedRecord: (pending: any, first: any, sessions: Row[]) => string;
  noteFirstRunStarted: (first: any | null, task: string, occurredAt: string) => any;
  noteFirstRunEnded: (first: any | null, occurredAt: string) => any | null;
  RenameLedger: new (deps: unknown) => any;
  PendingRename: new () => any;
  FirstRun: new () => any;
  RenameOutcome: new (kind: string, error: unknown) => any;
  RenameBody: new () => { title: string };
};
// ---- net/ApiClient.ets 的 ApiError 与 toApiError(原文) ----
const apiJs = ts.transpileModule(`${fnText(apiSrc, 'export class ApiError extends Error {', 'ApiClient.ets')}\n${fnText(apiSrc, 'export function toApiError(', 'ApiClient.ets')}`, TS).outputText;
const { ApiError, toApiError } = new Function(`${apiJs}\nreturn { ApiError, toApiError };`)() as { ApiError: new (status: number, code: string, message: string, recoverable: boolean) => Error & { status: number; code: string }; toApiError: (e: object) => { status: number; code: string; message: string } };
// ---- model/Guards.ets / SessionNotice.ets(整份)与 SessionList.ets 的两个换名字函数(原文) ----
const G = new Function(`${whole(guardsSrc)}\nreturn { guardSessionsResp, guardState, adoptRefresh, adoptAppend, adoptStaleError };`)() as { guardSessionsResp: (v: unknown) => { sessions: Row[]; nextCursor: string; workspace: string }; guardState: (v: unknown) => null; adoptRefresh: (...a: unknown[]) => boolean; adoptAppend: (...a: unknown[]) => boolean; adoptStaleError: (...a: unknown[]) => boolean };
const notice = new Function(`${whole(noticeSrc)}\nreturn { otherSessionNotice, approvalTool };`)() as { otherSessionNotice: (raw: unknown, cur: string) => unknown; approvalTool: (d: Record<string, Object>) => string };
const withTitleJs = ts.transpileModule(`${fnText(listSrc, 'export function withSessionTitle(', 'SessionList.ets')}\n${fnText(listSrc, 'export function withRenameTitles(', 'SessionList.ets')}`, TS).outputText;
const { withSessionTitle, withRenameTitles } = new Function(`${withTitleJs}\nreturn { withSessionTitle, withRenameTitles };`)() as { withSessionTitle: <T extends { id: string; title: string }>(rows: T[], id: string, title: string) => T[]; withRenameTitles: <T extends { id: string; title: string }>(rows: T[], titles: Map<string, string>) => T[] };

// ---- 夹具 ----
const row = (id: string, task: string, cwd: string, createdAt: string, title: string = ''): Row => ({ id, title, task, outcome: 'ok', turns: 1, toolUses: 0, time: '', cwd, branch: '', createdAt, updatedAt: createdAt });
const THREAD = 'web-mabc123';
const CWD = 'G:\\proj';
const TASK = '帮我写一个脚本';
/** run.started 信封的 occurredAt(到毫秒)。 */
const STARTED = '2026-12-19T04:00:05.400Z';
/** run.completed / run.failed 信封的 occurredAt。 */
const ENDED = '2026-12-19T04:00:09.000Z';
/** 内核记录的 createdAt:只到秒,落在这一回合里。 */
const CREATED = '2026-12-19T04:00:06.000Z';
const pend = (threadId: string = THREAD, title: string = '新名字', cwd: string = CWD): any => { const p = new M.PendingRename(); p.threadId = threadId; p.title = title; p.cwd = cwd; return p; };
const first = (task: string = TASK, startedAt: string = STARTED, endedAt: string = ENDED): any => { const f = new M.FirstRun(); f.task = task; f.startedAt = startedAt; f.endedAt = endedAt; return f; };
/** 账本 + 假的三个外部动作:列表按队列给(队列空了回 null = 没拿到;delayLists = 晚 5 毫秒才回), 改名按队列答(队列空了答存上了;hold = 答复握在手里) */
type Fake = { ledger: any; lists: Array<Row[] | null>; listCalls: number; sent: Array<[string, string]>; saved: string[]; ok: boolean[]; hold: boolean; release: Array<(ok: boolean) => void>; delayLists: boolean };
const fake = (): Fake => {
  const f: Fake = { ledger: null as any, lists: [], listCalls: 0, sent: [], saved: [], ok: [], hold: false, release: [], delayLists: false };
  f.ledger = new M.RenameLedger({
    list: (): Promise<Row[] | null> => {
      f.listCalls += 1;
      const next = f.lists.length > 0 ? f.lists.shift() as Row[] | null : null;
      if (!f.delayLists) { return Promise.resolve(next); }
      return new Promise<Row[] | null>((res) => { setTimeout(() => res(next), 5); });
    },
    rename: (id: string, title: string): Promise<boolean> => {
      f.sent.push([id, title]);
      if (f.hold) { return new Promise<boolean>((res) => { f.release.push((ok: boolean) => res(ok)); }); }
      return Promise.resolve(f.ok.length > 0 ? f.ok.shift() as boolean : true);
    },
    saved: (threadId: string): void => { f.saved.push(threadId); },
  });
  return f;
};
const firstRunOf = (ledger: any, threadId: string): any => ledger.firstRuns.get(threadId);
const pendingOf = (ledger: any, threadId: string): any => ledger.pending.get(threadId);

// ================= 原样拷贝 =================
test('LOC-F3v2 tests/rename-defer-ets.ts 与 model/RenameDefer.ets 逐字节相同', (): void => {
  assert.ok(readFileSync(copyFile).equals(readFileSync(deferFile)), '两份文件的字节相同(LF 换行、末尾有换行)');
  assert.equal(copySrc, deferSrc);
});

// ================= 纯函数:能不能对账 =================
test('LOC-F3v2 renameReady: 有待补存 ∧ 第一个回合三样都有才算;缺任何一样不算', (): void => {
  assert.equal(M.renameReady(null, null), false);
  assert.equal(M.renameReady(pend(), null), false, '没有第一个回合');
  assert.equal(M.renameReady(null, first()), false, '没有待补存');
  assert.equal(M.renameReady(pend(), first()), true);
  assert.equal(M.renameReady(pend(), first('', STARTED, ENDED)), false, '没有首句话');
  assert.equal(M.renameReady(pend(), first(TASK, '', ENDED)), false, '没有起始时刻');
  assert.equal(M.renameReady(pend(), first(TASK, STARTED, '')), false, '没有结束时刻(运行进行中)');
});

// ================= 纯函数:判定 =================
test('LOC-F3v2 对账:恰好一条对得上 → 这一条的记录号;列表为空 / 两条都对得上 → 不猜', (): void => {
  assert.equal(M.pickRenamedRecord(pend(), first(), [row('k1', TASK, CWD, CREATED)]), 'k1');
  assert.equal(M.pickRenamedRecord(pend(), first(), []), '');
  assert.equal(M.pickRenamedRecord(pend(), first(), [row('k1', TASK, CWD, CREATED), row('k2', TASK, CWD, CREATED)]), '');
  assert.equal(M.pickRenamedRecord(pend(), first(), [row('k1', TASK, CWD, CREATED, '内核里的旧名字')]), 'k1', '列表里的标题不参与判定');
});

test('LOC-F3v2 窗口:两头都算 —— 比起始那一秒早 1 秒算、再早不算;比结束晚 1 秒算、再晚不算;下界取整到秒', (): void => {
  const one = (createdAt: string): string => M.pickRenamedRecord(pend(), first(), [row('k1', TASK, CWD, createdAt)]);
  assert.equal(one('2026-12-19T04:00:04.000Z'), 'k1', '起始 04:00:05.400 → 那一秒是 04:00:05 → 再往前 1 秒 = 04:00:04, 算');
  assert.equal(one('2026-12-19T04:00:03.999Z'), '', '再早 1 毫秒就不算');
  assert.equal(one('2026-12-19T04:00:03.000Z'), '', '早 2 秒不算');
  assert.equal(one('2026-12-19T04:00:10.000Z'), 'k1', '结束 04:00:09.000 再往后 1 秒 = 04:00:10, 算');
  assert.equal(one('2026-12-19T04:00:10.001Z'), '', '再晚 1 毫秒就不算');
  assert.equal(one('2026-12-19T04:00:11.000Z'), '', '晚 2 秒不算');
  assert.equal(M.pickRenamedRecord(pend(), first(TASK, '2026-12-19T04:00:05.900Z', ENDED), [row('k1', TASK, CWD, '2026-12-19T04:00:04.500Z')]), 'k1', '下界是「起始时刻所在的那一秒」整秒再减 1 秒(不是起始的毫秒减 1 秒)');
});

test('LOC-F3v2 对账:cwd 不同不算(cwd 只是前缀相同也不算);task 不同不算(只差一个空格也不算)', (): void => {
  assert.equal(M.pickRenamedRecord(pend(), first(), [row('k1', TASK, 'G:\\other', CREATED)]), '');
  assert.equal(M.pickRenamedRecord(pend(THREAD, 'x', 'G:\\proj'), first(), [row('k1', TASK, 'G:\\proj2', CREATED)]), '');
  assert.equal(M.pickRenamedRecord(pend(), first(), [row('k1', '帮我写一个脚本 ', CWD, CREATED)]), '');
  assert.equal(M.pickRenamedRecord(pend(), first(), [row('k1', '帮我写脚本', CWD, CREATED)]), '');
});

test('LOC-F3v2 对账:线程号自己的那一行不算候选;窗口外、同首句话的旧记录不算;createdAt 不是时间不算', (): void => {
  assert.equal(M.pickRenamedRecord(pend(), first(), [row(THREAD, TASK, CWD, CREATED)]), '');
  assert.equal(M.pickRenamedRecord(pend(), first(), [row(THREAD, TASK, CWD, CREATED), row('k1', TASK, CWD, CREATED)]), 'k1', '加了别的会话那一行也不算');
  assert.equal(M.pickRenamedRecord(pend(), first(), [row('old', TASK, CWD, '2026-12-18T04:00:06.000Z')]), '');
  assert.equal(M.pickRenamedRecord(pend(), first(), [row('k1', TASK, CWD, 'not-a-time')]), '');
});

test('LOC-F3v2 对账:还没到能对账的时候不判(没有首句话 / 起始 / 结束);信封时刻解析不出来不判;余量常量 = 1000', (): void => {
  const rows = [row('k1', TASK, CWD, CREATED)];
  assert.equal(M.pickRenamedRecord(pend(), first('', STARTED, ENDED), rows), '');
  assert.equal(M.pickRenamedRecord(pend(), first(TASK, '', ENDED), rows), '');
  assert.equal(M.pickRenamedRecord(pend(), first(TASK, STARTED, ''), rows), '');
  assert.equal(M.pickRenamedRecord(pend(), first(TASK, 'bad', ENDED), rows), '');
  assert.equal(M.pickRenamedRecord(pend(), first(TASK, STARTED, 'bad'), rows), '');
  assert.equal(M.RENAME_SLACK_MS, 1000);
});

// ================= 纯函数:记运行 =================
test('LOC-F3v2 记运行:开始 —— 没有第一个回合才记(首句话 + 起始, 没有结束);已经有 → 原样是同一个', (): void => {
  const f1 = M.noteFirstRunStarted(null, TASK, STARTED);
  assert.equal(f1.task, TASK);
  assert.equal(f1.startedAt, STARTED);
  assert.equal(f1.endedAt, '');
  assert.equal(M.noteFirstRunStarted(f1, '第二句', '2026-12-19T05:00:00.000Z'), f1, '后面的回合不覆盖第一个');
});

test('LOC-F3v2 记运行:结束 —— 只记一次(新的对象, 首句话与起始照抄);没有第一个回合、或已经记过 → 原样', (): void => {
  const f1 = M.noteFirstRunStarted(null, TASK, STARTED);
  const f2 = M.noteFirstRunEnded(f1, ENDED);
  assert.notEqual(f2, f1);
  assert.equal(f2.task, TASK);
  assert.equal(f2.startedAt, STARTED);
  assert.equal(f2.endedAt, ENDED);
  assert.equal(M.noteFirstRunEnded(f2, '2026-12-19T06:00:00.000Z'), f2, '第二个回合结束不改写');
  assert.equal(M.noteFirstRunEnded(null, ENDED), null);
});

// ================= 账本:三个时机 =================
test('LOC-F3v2 流程:先改名(404)后发第一句 → 改名那一刻不取列表, 运行进行中也不取;第一个回合结束 → 取一次列表、改名请求发给的是记录号、待补存清掉、覆盖表里线程号那一项留着', async (): Promise<void> => {
  const f = fake();
  f.ledger.stage(THREAD, '新名字');
  f.ledger.notFound(THREAD, '新名字', CWD);
  await settle();
  assert.equal(f.listCalls, 0, '还没运行过 → 不取列表');
  f.ledger.runStarted(THREAD, TASK, STARTED);
  await settle();
  assert.equal(f.listCalls, 0, '运行进行中 → 不取列表');
  f.lists.push([row('k1', TASK, CWD, CREATED)]);
  f.ledger.runEnded(THREAD, ENDED);
  await settle();
  assert.equal(f.listCalls, 1);
  assert.deepEqual(f.sent, [['k1', '新名字']], '按内核的记录号改名, 不是线程号');
  assert.deepEqual(f.saved, [THREAD]);
  assert.equal(f.ledger.titleOf(THREAD, '回退'), '新名字', '存上了 → 覆盖表里线程号那一项留着: 活着的本地线程的工具栏标题与占位行从它读名字(LOC-F3v2B)');
  assert.equal(f.ledger.titleOf('k1', '内核里的名字'), '内核里的名字', '不往记录号上挪: 记录那一行用内核里的名字');
  assert.equal(pendingOf(f.ledger, THREAD), undefined);
  const titles = f.ledger.titlesFor([row('k1', TASK, CWD, CREATED, '新名字')]);
  assert.equal(titles.size, 0);
  assert.equal(f.sent.length, 1, '存上了之后再刷新不再发');
});

test('LOC-F3v2 流程:先发第一句、运行结束之后改名(404)→ 当场取一次列表对账、发给记录号、清掉', async (): Promise<void> => {
  const f = fake();
  f.ledger.runStarted(THREAD, TASK, STARTED);
  f.ledger.runEnded(THREAD, ENDED);
  await settle();
  assert.equal(f.listCalls, 0, '没有待补存的线程:运行结束不对账');
  f.lists.push([row('k1', TASK, CWD, CREATED)]);
  f.ledger.notFound(THREAD, '新名字', CWD);
  await settle();
  assert.equal(f.listCalls, 1, '改名回 404 的那一刻对账');
  assert.deepEqual(f.sent, [['k1', '新名字']]);
  assert.deepEqual(f.saved, [THREAD]);
});

test('LOC-F3v2 流程:第一句的运行进行中改名(404)→ 此刻不取列表;运行结束时对账、发给记录号、清掉', async (): Promise<void> => {
  const f = fake();
  f.ledger.runStarted(THREAD, TASK, STARTED);
  f.ledger.notFound(THREAD, '新名字', CWD);
  await settle();
  assert.equal(f.listCalls, 0);
  f.lists.push([row('k1', TASK, CWD, CREATED)]);
  f.ledger.runEnded(THREAD, ENDED);
  await settle();
  assert.deepEqual(f.sent, [['k1', '新名字']]);
  assert.deepEqual(f.saved, [THREAD]);
});

test('LOC-F3v2 流程:等列表的时候待补存换了 → 用此刻最新的那一条去对', async (): Promise<void> => {
  const f = fake();
  f.delayLists = true;
  f.lists.push([row('k1', TASK, CWD, CREATED)]);
  f.ledger.runStarted(THREAD, TASK, STARTED);
  f.ledger.notFound(THREAD, '旧名字', CWD);
  f.ledger.runEnded(THREAD, ENDED);
  f.ledger.notFound(THREAD, '新名字', CWD);   // 第一次取列表还没回来;这一次自己取列表 → 队列空了 = 没拿到 → 不发
  await settle(12);
  assert.equal(f.listCalls, 2);
  assert.deepEqual(f.sent, [['k1', '新名字']], '晚回来的那一次列表用的是最新的那一条待补存');
  assert.deepEqual(f.saved, [THREAD]);
});

// ================= 账本:不猜、留着、各对各的 =================
test('LOC-F3v2 流程:运行结束的时候列表没拿到 → 不发、留着;下一次刷新出现了 → 这一次才发、名字交给界面、存上回调一次', async (): Promise<void> => {
  const f = fake();
  f.ledger.notFound(THREAD, '新名字', CWD);
  f.ledger.runStarted(THREAD, TASK, STARTED);
  f.lists.push(null);
  f.ledger.runEnded(THREAD, ENDED);
  await settle();
  assert.equal(f.listCalls, 1);
  assert.deepEqual(f.sent, []);
  assert.deepEqual(f.saved, []);
  const titles = f.ledger.titlesFor([row('k1', TASK, CWD, CREATED)]);
  assert.deepEqual([...titles.entries()], [['k1', '新名字']], '对上的那一行标题 = 待补存的名字');
  await settle();
  assert.deepEqual(f.sent, [['k1', '新名字']]);
  assert.deepEqual(f.saved, [THREAD]);
  assert.equal(pendingOf(f.ledger, THREAD), undefined);
});

test('LOC-F3v2 流程:列表里还没有(零条)→ 不发、留着, 名字不交给界面', async (): Promise<void> => {
  const f = fake();
  f.ledger.notFound(THREAD, '新名字', CWD);
  f.lists.push([]);
  f.ledger.runStarted(THREAD, TASK, STARTED);
  f.ledger.runEnded(THREAD, ENDED);
  await settle();
  assert.deepEqual(f.sent, []);
  const titles = f.ledger.titlesFor([row('other', '别的话', CWD, CREATED)]);
  assert.equal(titles.size, 0);
  assert.deepEqual(f.sent, []);
  assert.notEqual(pendingOf(f.ledger, THREAD), undefined, '留着');
});

test('LOC-F3v2 流程:候选两条 → 运行结束与刷新都不发、不显示', async (): Promise<void> => {
  const f = fake();
  f.ledger.notFound(THREAD, '新名字', CWD);
  const two = [row('k1', TASK, CWD, CREATED), row('k2', TASK, CWD, CREATED)];
  f.lists.push(two);
  f.ledger.runStarted(THREAD, TASK, STARTED);
  f.ledger.runEnded(THREAD, ENDED);
  await settle();
  assert.equal(f.listCalls, 1, '取了列表');
  assert.deepEqual(f.sent, [], '不猜');
  assert.deepEqual(f.saved, []);
  const titles = f.ledger.titlesFor(two);
  assert.equal(titles.size, 0, '不显示');
  assert.deepEqual(f.sent, []);
});

test('LOC-F3v2 流程:第一个回合结束时列表没拿到 → 第二个回合结束时再对, 用的仍是第一个回合的首句话与窗口', async (): Promise<void> => {
  const f = fake();
  f.ledger.notFound(THREAD, '新名字', CWD);
  f.ledger.runStarted(THREAD, TASK, STARTED);
  f.lists.push(null);
  f.ledger.runEnded(THREAD, ENDED);
  await settle();
  assert.deepEqual(f.sent, []);
  f.ledger.runStarted(THREAD, '第二句', '2026-12-19T05:00:00.000Z');
  f.lists.push([row('k1', TASK, CWD, CREATED), row('k2', '第二句', CWD, '2026-12-19T05:00:01.000Z')]);
  f.ledger.runEnded(THREAD, '2026-12-19T05:00:05.000Z');
  await settle();
  assert.deepEqual(f.sent, [['k1', '新名字']], '认的是第一个回合建的那条记录(首句话是第一句), 不是第二句的那条');
  assert.deepEqual(f.saved, [THREAD]);
});

test('LOC-F3v2 流程:同一个线程改了两次名(都在运行之前)→ 只认最新的名字', async (): Promise<void> => {
  const f = fake();
  f.ledger.notFound(THREAD, '旧名字', CWD);
  f.ledger.notFound(THREAD, '新名字', CWD);
  f.lists.push([row('k1', TASK, CWD, CREATED)]);
  f.ledger.runStarted(THREAD, TASK, STARTED);
  f.ledger.runEnded(THREAD, ENDED);
  await settle();
  assert.deepEqual(f.sent, [['k1', '新名字']]);
  assert.deepEqual(f.saved, [THREAD]);
});

test('LOC-F3v2 流程:运行进行中又改了一次名 → 名字是新的那个', async (): Promise<void> => {
  const f = fake();
  f.lists.push([row('k1', TASK, CWD, CREATED)]);
  f.ledger.notFound(THREAD, '旧名字', CWD);
  f.ledger.runStarted(THREAD, TASK, STARTED);
  f.ledger.notFound(THREAD, '新名字', CWD);
  f.ledger.runEnded(THREAD, ENDED);
  await settle();
  assert.deepEqual(f.sent, [['k1', '新名字']]);
});

test('LOC-F3v2 流程:等答复的时候又改了一次名 → 旧名字那一条存上了也不删新名字那一条, 新名字落在同一条记录上, 存上回调一次', async (): Promise<void> => {
  const f = fake();
  f.hold = true;
  for (let i = 0; i < 4; i++) { f.lists.push([row('k1', TASK, CWD, CREATED)]); }
  f.ledger.runStarted(THREAD, TASK, STARTED);
  f.ledger.runEnded(THREAD, ENDED);
  f.ledger.stage(THREAD, '旧名字');
  f.ledger.notFound(THREAD, '旧名字', CWD);
  await settle();
  assert.deepEqual(f.sent, [['k1', '旧名字']], '旧名字的补存请求在途');
  f.ledger.stage(THREAD, '新名字');
  f.ledger.notFound(THREAD, '新名字', CWD);
  await settle();
  assert.deepEqual(f.sent, [['k1', '旧名字'], ['k1', '新名字']], '新名字也发出去了(在途)');
  f.release[0](true);
  await settle();
  assert.deepEqual(f.saved, [], '旧名字存上了, 新名字那一条还留着');
  assert.equal(pendingOf(f.ledger, THREAD).title, '新名字');
  assert.deepEqual(f.sent[2], ['k1', '新名字'], '紧接着为这个线程再对一次');
  for (const rel of f.release.splice(0)) { rel(true); }
  await settle();
  assert.deepEqual(f.saved, [THREAD], '存上回调只一次');
  assert.equal(pendingOf(f.ledger, THREAD), undefined);
  assert.equal(f.ledger.titleOf(THREAD, '回退'), '新名字', 'LOC-F3v2B: 在途时换的新名字存上了, 覆盖表里留着的也是它');
});

test('LOC-F3v2 流程:没存上(内核又回 404 / 别的失败)→ 留着, 下一次再发', async (): Promise<void> => {
  const f = fake();
  f.ledger.notFound(THREAD, '新名字', CWD);
  f.ok.push(false);
  f.lists.push([row('k1', TASK, CWD, CREATED)], [row('k1', TASK, CWD, CREATED)]);
  f.ledger.runStarted(THREAD, TASK, STARTED);
  f.ledger.runEnded(THREAD, ENDED);
  await settle();
  assert.deepEqual(f.sent, [['k1', '新名字']]);
  assert.deepEqual(f.saved, []);
  assert.notEqual(pendingOf(f.ledger, THREAD), undefined, '留着');
  f.ledger.titlesFor([row('k1', TASK, CWD, CREATED)]);
  await settle();
  assert.equal(f.sent.length, 2, '下一次再发');
  assert.deepEqual(f.saved, [THREAD]);
});

test('LOC-F3v2 流程:settle(直接存上 / 别的失败)之后不对账、不发;覆盖表清掉', async (): Promise<void> => {
  const f = fake();
  f.ledger.stage(THREAD, '新名字');
  f.ledger.notFound(THREAD, '新名字', CWD);
  f.ledger.settle(THREAD);
  f.ledger.runStarted(THREAD, TASK, STARTED);
  f.ledger.runEnded(THREAD, ENDED);
  await settle();
  assert.equal(f.listCalls, 0);
  assert.deepEqual(f.sent, []);
  assert.equal(f.ledger.titleOf(THREAD, '回退'), '回退');
});

test('LOC-F3v2 流程:别的线程不碰;两条待补存各对各的', async (): Promise<void> => {
  const f = fake();
  f.ledger.notFound(THREAD, '新名字', CWD);
  f.ledger.notFound('web-other', '另一个', CWD);
  f.lists.push([row('k1', TASK, CWD, CREATED), row('k2', '另一句', CWD, CREATED)], [row('k1', TASK, CWD, CREATED), row('k2', '另一句', CWD, CREATED)]);
  f.ledger.runStarted(THREAD, TASK, STARTED);
  f.ledger.runEnded(THREAD, ENDED);
  await settle();
  assert.deepEqual(f.sent, [['k1', '新名字']], '只有第一个线程的第一个回合结束了, 只发它的');
  f.ledger.runStarted('web-other', '另一句', STARTED);
  f.ledger.runEnded('web-other', ENDED);
  await settle();
  assert.deepEqual(f.sent, [['k1', '新名字'], ['k2', '另一个']], '各对各的记录');
  assert.deepEqual(f.saved, [THREAD, 'web-other']);
});

test('LOC-F3v2 账本:先上屏 → 覆盖表里有;settle → 两个都清', (): void => {
  const f = fake();
  f.ledger.stage('web-1', '新名字');
  assert.equal(f.ledger.titleOf('web-1', '旧'), '新名字');
  assert.equal(f.ledger.titleOf('web-2', '旧'), '旧', '别的会话用内核里的名字');
  f.ledger.settle('web-1');
  assert.equal(f.ledger.titleOf('web-1', '旧'), '旧');
});

// ================= AppStore:帧处理里记运行 =================
type Posted = Array<[string, string]>;
type Raw = { id: string; event: string; data: string };
const hmh = (kind: string, sid: string, payload: Record<string, unknown> = {}, occurredAt: string = STARTED): Raw => ({
  id: '', event: 'hmh',
  data: JSON.stringify({ schemaVersion: 1, eventId: `evt-${kind}-${sid}`, sessionId: sid, runId: 'run-1', seq: 1, occurredAt, kind, payload }),
});
/** 旧事件名的帧(hmh web start 起的内核只发这些;没有时刻) */
const legacy = (event: string, data: Record<string, unknown>): Raw => ({ id: '', event, data: JSON.stringify(data) });
type StoreOpts = { renameReplies?: Array<'ok' | '404' | '500'>; listReplies?: Array<Row[] | null | 'net'> };
type StoreRec = { posted: Posted; gets: string[]; rev: () => number; opts: Required<StoreOpts> };
/** 假的 AppStore:帧处理 + 改名 + 对账的方法都是原文;内核接口按队列应答 */
const buildStore = (o: StoreOpts = {}): { self: any; rec: StoreRec } => {
  const opts: Required<StoreOpts> = { renameReplies: o.renameReplies ?? [], listReplies: o.listReplies ?? [] };
  const posted: Posted = [];
  const gets: string[] = [];
  let rev = 0;
  const js = ts.transpileModule(`class T {\n${methodPub(store, 'renameSession(id: string, title: string, cwd: string): Promise<RenameOutcome> {', 'AppStore.ets')}\n${methodPub(store, 'renameTitle(id: string, fallback: string): string {', 'AppStore.ets')}\n${methodPub(store, 'renameTitlesFor(rows: SessionInfo[]): Map<string, string> {', 'AppStore.ets')}\n${method(store, 'notifyRename', 'AppStore.ets')}\n${method(store, 'handleFrame', 'AppStore.ets')}\n${method(store, 'noteRenameRun', 'AppStore.ets')}\n${method(store, 'renameLedger', 'AppStore.ets')}\n${methodAsync(store, 'renameList', 'AppStore.ets')}\n${methodAsync(store, 'renameRecord', 'AppStore.ets')}\n${method(store, 'toastOtherApproval', 'AppStore.ets')}\n${method(store, 'parkFrame', 'AppStore.ets')}\n${method(store, 'appendParked', 'AppStore.ets')}\n}`, TS).outputText;
  const T = new Function('toRunEvent', 'reduce', 'guardState', 'guardSessionsResp', 'otherSessionNotice', 'approvalTool', 'toast', 't', 'loc', 'console', 'newChatState', 'StreamItem', 'ApiError', 'toApiError', 'RenameBody', 'RenameOutcome', 'RenameLedger', 'AppStorage', `${js}\nreturn T;`)(
    toRunEvent, reduce, G.guardState, G.guardSessionsResp, notice.otherSessionNotice, notice.approvalTool,
    (): void => {}, (): string => '', (): string => 'zh', { info: (): void => {} },
    newChatState, StreamItem, ApiError, toApiError, M.RenameBody, M.RenameOutcome, M.RenameLedger,
    { get: (): number => rev, setOrCreate: (_k: string, v: number): void => { rev = v; } },
  ) as new () => any;
  const self = new T();
  self.seq = 0;
  self.chat = newChatState('sess-other');
  self.serverState = null;
  self.lastRunResult = '';
  self.parked = new Map<string, any>();
  self.renameLedgerBox = null;
  self.publishNotify = (): Promise<void> => Promise.resolve();
  self.notifyChat = (): void => {};
  self.notifyServer = (): void => {};
  self.cancelQueueFallback = (): void => {};
  self.armQueueFallback = (): void => {};
  self.api = (): any => ({
    postJson: (url: string, body: { title: string }): Promise<unknown> => {
      if (!/\/rename$/.test(url)) { return Promise.resolve({ ok: true }); }
      posted.push([url, body.title]);
      const r = opts.renameReplies.length > 0 ? opts.renameReplies.shift() as 'ok' | '404' | '500' : 'ok';
      if (r === 'ok') { return Promise.resolve({ ok: true }); }
      return Promise.reject(new ApiError(r === '404' ? 404 : 500, r === '404' ? 'not-found' : 'internal', r === '404' ? 'session not found' : 'oops', false));
    },
    getJson: (url: string): Promise<unknown> => {
      gets.push(url);
      const r = opts.listReplies.length > 0 ? opts.listReplies.shift() as Row[] | null | 'net' : [];
      if (r === 'net') { return Promise.reject(new ApiError(0, 'net', 'unreachable', true)); }
      return Promise.resolve({ sessions: r ?? [], nextCursor: '', workspace: 'ws' });
    },
  });
  return { self, rec: { posted, gets, rev: () => rev, opts } };
};

test('LOC-F3v2 AppStore 端到端(信封):改在发第一句之前 → 看着别的会话也记下了这个线程的第一个回合 → 运行结束取一次列表 → 改名请求发给的是记录号', async (): Promise<void> => {
  const b = buildStore({ renameReplies: ['404'], listReplies: [[row('k1', TASK, CWD, CREATED)]] });
  const r = await b.self.renameSession('web-a', '新名字', CWD);
  await settle();
  assert.equal(r.kind, 'notFound');
  assert.equal(b.self.renameTitle('web-a', '新会话'), '新名字', '界面上是新名字');
  assert.equal(b.rec.gets.length, 0, '还没运行过, 不取列表');
  b.self.handleFrame(hmh('run.started', 'web-a', { task: TASK }, STARTED), 'sess-other');
  b.self.handleFrame(hmh('delta', 'web-a', { chunk: 'x' }, STARTED), 'sess-other');
  assert.equal(b.rec.gets.length, 0, '运行进行中不取列表');
  assert.equal(firstRunOf(b.self.renameLedger(), 'web-a').task, TASK, '别的会话的运行也记(在归约丢掉它的帧之前)');
  assert.equal(firstRunOf(b.self.renameLedger(), 'web-a').startedAt, STARTED, '时刻用信封的 occurredAt');
  b.self.handleFrame(hmh('run.completed', 'web-a', { text: 'x' }, ENDED), 'sess-other');
  await settle();
  assert.deepEqual(b.rec.gets, ['/api/sessions?limit=100']);
  assert.deepEqual(b.rec.posted, [['/api/sessions/web-a/rename', '新名字'], ['/api/sessions/k1/rename', '新名字']], '补存发的是记录号');
  assert.equal(b.self.renameTitle('web-a', '新会话'), '新名字', '存上了 → 覆盖表里线程号那一项留着: 工具栏标题从它读(LOC-F3v2B)');
  assert.equal(b.self.renameTitle('k1', '内核里的名字'), '内核里的名字', '不往记录号上挪: 记录那一行用内核里的名字');
  assert.equal(b.rec.rev(), 2, '上屏、存上了');
  assert.equal(firstRunOf(b.self.renameLedger(), 'web-a').endedAt, ENDED);
});

test('LOC-F3v2 AppStore 端到端(旧事件名):busy(true)记首句话与起始、final 记结束(时刻用收到那一刻的本机时钟)→ 对账 → 发给记录号', async (): Promise<void> => {
  const b = buildStore({ renameReplies: ['404'] });
  await b.self.renameSession('web-b', '名字', CWD);
  await settle();
  const before = Date.now();
  b.self.handleFrame(legacy('busy', { busy: true, task: '旧协议的第一句', mode: 'ask', sessionId: 'web-b', runId: 'r1' }), '');
  const f1 = firstRunOf(b.self.renameLedger(), 'web-b');
  assert.equal(f1.task, '旧协议的第一句');
  assert.ok(Date.parse(f1.startedAt) >= before && Date.parse(f1.startedAt) <= Date.now(), '旧协议帧没有时刻, 用本机时钟');
  assert.equal(f1.endedAt, '');
  assert.equal(b.rec.gets.length, 0);
  b.rec.opts.listReplies.push([row('k2', '旧协议的第一句', CWD, new Date().toISOString())]);
  b.self.handleFrame(legacy('final', { text: '答', sessionId: 'web-b', runId: 'r1' }), '');
  await settle();
  const endedAt = firstRunOf(b.self.renameLedger(), 'web-b').endedAt;
  assert.ok(Date.parse(endedAt) >= Date.parse(f1.startedAt) && Date.parse(endedAt) <= Date.now(), '结束时刻也是本机时钟');
  assert.deepEqual(b.rec.gets, ['/api/sessions?limit=100'], '运行结束 → 对账');
  assert.deepEqual(b.rec.posted, [['/api/sessions/web-b/rename', '名字'], ['/api/sessions/k2/rename', '名字']], '发给记录号');
});

test('LOC-F3v2 AppStore(旧事件名):error 帧也算运行结束(与归约把它当 run.failed 一致)', async (): Promise<void> => {
  const b = buildStore({ renameReplies: ['404'] });
  await b.self.renameSession('web-c', '名字', CWD);
  await settle();
  b.self.handleFrame(legacy('busy', { busy: true, task: '会失败的一句', sessionId: 'web-c', runId: 'r1' }), 'sess-other');
  b.self.handleFrame(legacy('error', { message: 'boom', sessionId: 'web-c' }), 'sess-other');
  await settle();
  const f1 = firstRunOf(b.self.renameLedger(), 'web-c');
  assert.equal(f1.task, '会失败的一句');
  assert.notEqual(f1.endedAt, '', '结束时刻记上了');
  assert.equal(b.rec.gets.length, 1, '运行结束 → 对账(列表里没有对得上的, 不发)');
  assert.equal(b.rec.posted.length, 1, '没有对上的记录, 不发');
  // 信封那一路:run.failed 同样算结束
  const b2 = buildStore({ renameReplies: ['404'], listReplies: [[row('k3', '会失败的一句', CWD, CREATED)]] });
  await b2.self.renameSession('web-d', '名字', CWD);
  await settle();
  b2.self.handleFrame(hmh('run.started', 'web-d', { task: '会失败的一句' }, STARTED), 'sess-other');
  b2.self.handleFrame(hmh('run.failed', 'web-d', { error: 'x' }, ENDED), 'sess-other');
  await settle();
  assert.equal(firstRunOf(b2.self.renameLedger(), 'web-d').endedAt, ENDED, '信封 run.failed 也算结束');
  assert.deepEqual(b2.rec.posted, [['/api/sessions/web-d/rename', '名字'], ['/api/sessions/k3/rename', '名字']], '对上了 → 发给记录号');
});

test('LOC-F3v2 AppStore 记运行:没有会话号的帧、与运行起止无关的帧不记;busy(false) 不记;信封里没有 payload → 首句话是空串(永远对不上, 不猜)', async (): Promise<void> => {
  const b = buildStore();
  const led = (): any => b.self.renameLedger();
  b.self.handleFrame(legacy('line', { text: 'x' }), 'sess-other');
  b.self.handleFrame(legacy('busy', { busy: true, task: '没有会话号' }), 'sess-other');
  b.self.handleFrame(legacy('busy', { busy: false, sessionId: 'web-x' }), 'sess-other');
  b.self.handleFrame(hmh('tool.started', 'web-x', { name: 'read_file' }), 'sess-other');
  assert.equal(led().firstRuns.size, 0, '都不记');
  b.self.handleFrame(hmh('run.started', 'web-x', {}, ''), 'sess-other');
  const f1 = firstRunOf(led(), 'web-x');
  assert.equal(f1.task, '', '没有 payload');
  const before = Date.now();
  b.self.handleFrame(hmh('run.started', 'web-y', { task: '有首句' }, 'bad-time'), 'sess-other');
  assert.equal(firstRunOf(led(), 'web-y').task, '有首句');
  assert.equal(firstRunOf(led(), 'web-y').startedAt, 'bad-time', '信封上有什么就记什么(解析不出来 → 不判)');
  assert.ok(before > 0);
});

test('LOC-F3v2 AppStore:改名直接存上 / 别的失败 → 不进待补存, 之后的运行结束不取列表;renameTitlesFor 交给账本', async (): Promise<void> => {
  const ok = buildStore();
  await ok.self.renameSession('web-a', '新名字', CWD);
  await ok.self.renameSession('web-b', 'x', CWD);
  await settle();
  assert.equal(ok.self.renameLedger().pending.size, 0);
  ok.self.handleFrame(hmh('run.started', 'web-a', { task: TASK }, STARTED), 'sess-other');
  ok.self.handleFrame(hmh('run.completed', 'web-a', {}, ENDED), 'sess-other');
  await settle();
  assert.equal(ok.rec.gets.length, 0);
  const failed = buildStore({ renameReplies: ['500'] });
  const r = await failed.self.renameSession('web-a', '新名字', CWD);
  await settle();
  assert.equal(r.kind, 'failed');
  assert.equal(failed.self.renameLedger().pending.size, 0);
  const titles = failed.self.renameTitlesFor([row('k1', TASK, CWD, CREATED)]);
  assert.equal(titles.size, 0, '没有待补存 → 没有要换的标题');
});

test('LOC-F3v2 AppStore:补存没存上(记录号改名回 500)→ 留着待补存、覆盖表留着;下一次刷新对上了再发、那一行标题交给界面、存上后覆盖表里线程号那一项留着', async (): Promise<void> => {
  const rows = [row('k1', TASK, CWD, CREATED)];
  const b = buildStore({ renameReplies: ['404', '500'], listReplies: [rows] });
  await b.self.renameSession('web-a', '新名字', CWD);
  await settle();
  b.self.handleFrame(hmh('run.started', 'web-a', { task: TASK }, STARTED), 'sess-other');
  b.self.handleFrame(hmh('run.completed', 'web-a', {}, ENDED), 'sess-other');
  await settle();
  assert.deepEqual(b.rec.posted, [['/api/sessions/web-a/rename', '新名字'], ['/api/sessions/k1/rename', '新名字']], '补存发出去了, 内核回 500');
  assert.equal(b.self.renameTitle('web-a', '新会话'), '新名字', '没存上 → 覆盖表留着');
  assert.equal(b.self.renameLedger().pending.size, 1, '待补存留着');
  const titles = b.self.renameTitlesFor(rows);
  assert.deepEqual([...titles.entries()], [['k1', '新名字']], '刷新时对上的那一行标题 = 待补存的名字');
  await settle();
  assert.equal(b.rec.posted.length, 3, '刷新这一次又发了一遍(这回存上了)');
  assert.equal(b.self.renameTitle('web-a', '新会话'), '新名字', '存上了 → 覆盖表里线程号那一项留着: 工具栏标题从它读(LOC-F3v2B)');
  assert.equal(b.self.renameTitle('k1', '内核里的名字'), '内核里的名字', '不往记录号上挪: 记录那一行用内核里的名字');
  assert.equal(b.rec.rev(), 2, '上屏、存上了(没存上那一次不发信号)');
});

test('LOC-F3v2B(取证机上量到的):名字存到内核那条记录上之后, 这个线程的名字还是它 —— 先聊后改、先改后聊都是;记录那一行仍用内核里的名字', async (): Promise<void> => {
  // 2026-12-19 取证机(真实内核, 旧事件名):LOC-F3v2 的包里名字一存上, 工具栏标题当场退回「新会话」—— 账本在存上时撤了覆盖表里线程号那一项,
  // 而这里工具栏标题与活着的本地线程的占位行正是从那一项读名字的(Windows 的名字留在会话行里, 撤了看不见)。
  const rows = [row('k1', TASK, CWD, CREATED)];
  // 先发第一句、运行结束之后改名(404)→ 当场对账、存上
  const b = buildStore({ renameReplies: ['404'], listReplies: [rows] });
  b.self.handleFrame(hmh('run.started', 'web-a', { task: TASK }, STARTED), 'sess-other');
  b.self.handleFrame(hmh('run.completed', 'web-a', {}, ENDED), 'sess-other');
  await b.self.renameSession('web-a', '新名字', CWD);
  await settle();
  assert.deepEqual(b.rec.posted, [['/api/sessions/web-a/rename', '新名字'], ['/api/sessions/k1/rename', '新名字']], '补存发的是记录号');
  assert.equal(b.self.renameTitle('web-a', '新会话'), '新名字', '先聊后改: 存上之后工具栏标题还是这个名字');
  assert.equal(b.self.renameLedger().pending.size, 0, '待补存清掉了');
  // 先改名、后发第一句 → 运行结束时对账、存上
  const c = buildStore({ renameReplies: ['404', 'ok', '404'], listReplies: [rows] });
  await c.self.renameSession('web-b', '另一个', CWD);
  await settle();
  assert.equal(c.rec.gets.length, 0, '还没运行过, 不取列表');
  c.self.handleFrame(hmh('run.started', 'web-b', { task: TASK }, STARTED), 'sess-other');
  c.self.handleFrame(hmh('run.completed', 'web-b', {}, ENDED), 'sess-other');
  await settle();
  assert.deepEqual(c.rec.posted, [['/api/sessions/web-b/rename', '另一个'], ['/api/sessions/k1/rename', '另一个']], '补存发的是记录号');
  assert.equal(c.self.renameTitle('web-b', '新会话'), '另一个', '先改后聊: 存上之后还是这个名字');
  assert.equal(c.self.renameTitle('k1', '内核里的名字'), '内核里的名字', '记录那一行不盖: 名字来自内核');
  // 存上之后再改一次名(这个线程在内核里仍没有以它为号的记录)→ 又是 404 → 当场对账;这次列表没给东西 → 留着, 名字换成本次的
  await c.self.renameSession('web-b', '再改一次', CWD);
  await settle();
  assert.deepEqual(c.rec.posted[2], ['/api/sessions/web-b/rename', '再改一次']);
  assert.equal(c.self.renameTitle('web-b', '新会话'), '再改一次', '还是认最新的');
});

// ================= Sidebar:列表到了先对账 =================
type Page = { sessions: Row[]; nextCursor: string };
type SideRec = { fed: Array<Array<Row>>; urls: string[] };
/** 假的侧栏:refresh / loadMore 是原文;列表接口按页给, renameTitlesFor 记下喂进去的行、回给定的标题 */
const buildSide = (pages: Page[], titles: Map<string, string>): { self: any; rec: SideRec } => {
  const rec: SideRec = { fed: [], urls: [] };
  const js = ts.transpileModule(`class T {\n${methodAsync(side, 'refresh', 'Sidebar.ets')}\n${methodAsync(side, 'loadMore', 'Sidebar.ets')}\n}`, TS).outputText;
  const T = new Function('guardSessionsResp', 'adoptRefresh', 'adoptAppend', 'adoptStaleError', 'withRenameTitles', 'ApiError', 'toApiError', `${js}\nreturn T;`)(G.guardSessionsResp, G.adoptRefresh, G.adoptAppend, G.adoptStaleError, withRenameTitles, ApiError, toApiError) as new () => any;
  const self = new T();
  self.refreshSeq = 0;
  self.loading = false;
  self.errMsg = '';
  self.sessions = [];
  self.nextCursor = '';
  self.L = (key: string): string => key;
  self.errText = (): string => 'err';
  self.publishTitle = (): void => {};
  self.store = {
    isDemo: (): boolean => false,
    api: (): any => ({
      getJson: (url: string): Promise<unknown> => {
        rec.urls.push(url);
        const p = pages.shift() as Page | undefined;
        return Promise.resolve({ sessions: p === undefined ? [] : p.sessions, nextCursor: p === undefined ? '' : p.nextCursor, workspace: 'ws' });
      },
    }),
    renameTitlesFor: (rows: Row[]): Map<string, string> => { rec.fed.push(rows); return titles; },
  };
  return { self, rec };
};

test('LOC-F3v2 侧栏刷新:拿到列表之后先对账(喂进去的是接口给的那一页), 对上的那一行标题换成待补存的名字, 其余行不动', async (): Promise<void> => {
  const k1 = row('k1', TASK, CWD, CREATED);
  const k2 = row('k2', '别的话', CWD, CREATED, '内核里的名字');
  const b = buildSide([{ sessions: [k1, k2], nextCursor: 'c1' }], new Map([['k1', '新名字']]));
  await b.self.refresh();
  assert.deepEqual(b.rec.urls, ['/api/sessions?limit=50']);
  assert.equal(b.rec.fed.length, 1, '对账一次');
  assert.deepEqual(b.rec.fed[0].map((x) => [x.id, x.title]), [['k1', ''], ['k2', '内核里的名字']], '喂进去的是接口给的那一页(守卫之后的), 标题还没换');
  assert.deepEqual(b.self.sessions.map((x: [string, string]) => [x.id, x.title]), [['k1', '新名字'], ['k2', '内核里的名字']]);
  assert.equal(b.self.nextCursor, 'c1');
  assert.equal(b.self.loading, false);
});

test('LOC-F3v2 侧栏翻页:加载更多拿到的那一页也照样对账(接在后面, 前面的行不动)', async (): Promise<void> => {
  const k1 = row('k1', TASK, CWD, CREATED);
  const k3 = row('k3', '第三句', CWD, CREATED);
  const b = buildSide([{ sessions: [k1], nextCursor: 'c1' }, { sessions: [k3, row('k4', '第四句', CWD, CREATED, '四')], nextCursor: '' }], new Map([['k1', '新名字'], ['k3', '第三个']]));
  await b.self.refresh();
  await b.self.loadMore();
  assert.deepEqual(b.rec.urls, ['/api/sessions?limit=50', '/api/sessions?limit=50&cursor=c1']);
  assert.equal(b.rec.fed.length, 2, '翻页那一页也对一次');
  assert.deepEqual(b.self.sessions.map((x: [string, string]) => [x.id, x.title]), [['k1', '新名字'], ['k3', '第三个'], ['k4', '四']]);
  assert.equal(b.self.nextCursor, '');
  await b.self.loadMore();
  assert.equal(b.rec.fed.length, 2, '没有下一页 → 不再请求');
});

// ================= SessionList.withRenameTitles =================
test('LOC-F3v2 withRenameTitles: 对上的那几行换名字(新数组、新对象), 其余行原样是同一个引用;titles 为空 / 列表里没有那些行 → 原样返回同一个数组', (): void => {
  const a = { id: 'a', title: '甲' };
  const b = { id: 'b', title: '乙' };
  const c = { id: 'c', title: '丙' };
  const rows = [a, b, c];
  const out = withRenameTitles(rows, new Map([['b', '乙二'], ['c', '丙二']]));
  assert.equal(out.length, 3);
  assert.equal(out[0], a);
  assert.notEqual(out[1], b);
  assert.notEqual(out[2], c);
  assert.deepEqual(out.map((x) => [x.id, x.title]), [['a', '甲'], ['b', '乙二'], ['c', '丙二']]);
  assert.deepEqual(b, { id: 'b', title: '乙' }, '原来的对象不动');
  assert.equal(withRenameTitles(rows, new Map()), rows, 'titles 为空 → 原样返回同一个数组');
  assert.equal(withRenameTitles(rows, new Map([['zzz', 'x']])), rows, '列表里没有那些行 → 原样返回同一个数组');
});

// ================= 源码钉 =================
test('LOC-F3v2 源码钉: 帧处理里在归约之前交给账本(恰好一处);旧的按线程号补存删干净;改名请求只有两处;侧栏两处对账、改名带 cwd', (): void => {
  const hf = braces(store, '\n  private handleFrame(f: SseFrame, sessionId: string): void {', 'AppStore.ets');
  assert.equal(hits(hf, /this\.noteRenameRun\(f\.event, data\)/), 1);
  assert.ok(hf.indexOf('this.noteRenameRun(f.event, data)') < hf.indexOf('const other = otherSessionNotice(raw, sessionId)'), '在归约(与别的会话的通知)之前');
  assert.equal(store.includes('flushPendingRename'), false);
  assert.equal(store.includes('renameDefer'), false);
  assert.ok(store.includes("import { RenameLedger, RenameLedgerDeps, RenameOutcome, RenameBody } from './RenameDefer'"));
  assert.ok(store.includes("import { guardState, guardSessionsResp } from '../model/Guards'"));
  assert.ok(store.includes("import { SessionDetail, SessionMessage, SessionInfo } from '../model/Types'"), '账本的接口类型 SessionInfo 要引(ArkTS 编译器只在设备编译时才报漏引 —— 监督者 2026-12-19 临时编译时踩到过)');
  assert.ok(store.includes('private renameLedgerBox: RenameLedger | null = null'));
  assert.ok(store.includes("this.api().getJson<Object>('/api/sessions?limit=100')"), '对账用的列表与 Windows 同一个入口');
  assert.ok(store.includes('d.notFound(id, title, cwd)'), '404 → 记待补存(带 cwd)');
  assert.ok(store.includes('renameSession(id: string, title: string, cwd: string): Promise<RenameOutcome>'));
  assert.ok(store.includes('renameTitlesFor(rows: SessionInfo[]): Map<string, string>'));
  assert.equal(hits(store, /'\/api\/sessions\/' \+ encodeURIComponent\((id|recordId)\) \+ '\/rename'/), 2, '改名请求只有两处(线程号一处、记录号一处)');
  assert.ok(listSrc.includes('export function withRenameTitles(rows: SessionInfo[], titles: Map<string, string>): SessionInfo[] {'));
  assert.ok(side.includes("this.store.renameSession(id, title, this.cwdOf(id))"), '改名请求带上本地这一行的 cwd');
  assert.equal(hits(side, /withRenameTitles\(g\.sessions, this\.store\.renameTitlesFor\(g\.sessions\)\)/), 2, 'refresh 与 loadMore 各一处');
  assert.ok(side.includes('withNewSessionRow, withSessionTitle, withRenameTitles } from \'../model/SessionList\''));
  assert.ok(deferSrc.includes("import { SessionInfo } from './Types'"), '账本用的行类型就是 /api/sessions 的那一个');
});
