// LOC-F3v / LOC-F3v2: runtime 里还没有的会话(本地新建、还没发过消息)改名,不再报「重命名失败」。
//   基准 = Windows App.tsx commitRename:先上屏;内核答 NOT_FOUND(404)→ 记进改名账本的待补存、覆盖表留着、提示按成功;
//   别的失败 → 回滚 + 提示失败。
//   对账与补存(记每个线程的第一个回合、三个时机、按内核的记录号改名)在 LOC-F3v2,见 tests/locf3v2-rename-ledger.test.ts;
//   这一份只管改名请求的三个结果与侧栏的先上屏 / 回滚。
// 做法:把各处方法原文取出来、转译后在假对象上真跑(RenameDefer 整份转译;ApiError / toApiError 取 net/ApiClient.ets 的原文)。宿主机跑。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const deferSrc = lf(join(etsDir, 'model', 'RenameDefer.ets'));
const store = lf(join(etsDir, 'model', 'AppStore.ets'));
const side = lf(join(etsDir, 'pages', 'Sidebar.ets'));
const listSrc = lf(join(etsDir, 'model', 'SessionList.ets'));
const apiSrc = lf(join(etsDir, 'net', 'ApiClient.ets'));
const i18nSrc = lf(join(etsDir, 'model', 'I18n.ets'));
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
/** 公开方法:按签名(第一行)找 */
const methodPub = (src: string, sig: string, file: string): string => braces(src, `\n  ${sig}`, file, false).slice(1);
const fnText = (src: string, head: string, file: string): string => braces(src, head, file).replace(/^export /, '');

// ---- net/ApiClient.ets 的 ApiError 与 toApiError(原文) ----
const apiJs = ts.transpileModule(`${fnText(apiSrc, 'export class ApiError extends Error {', 'ApiClient.ets')}\n${fnText(apiSrc, 'export function toApiError(', 'ApiClient.ets')}`, TS).outputText;
const { ApiError, toApiError } = new Function(`${apiJs}\nreturn { ApiError, toApiError };`)() as { ApiError: new (status: number, code: string, message: string, recoverable: boolean) => Error & { status: number; code: string }; toApiError: (e: object) => { status: number; code: string; message: string } };

// ---- model/RenameDefer.ets 整份 ----
const deferJs = ts.transpileModule(deferSrc.replace(/^import [^\n]*\n/gm, '').replace(/^export /gm, ''), TS).outputText;
const D = new Function(`${deferJs}\nreturn { RenameLedger, RenameOutcome, RenameBody };`)() as { RenameLedger: new (deps: unknown) => any; RenameOutcome: new (kind: string, error: unknown) => any; RenameBody: new () => { title: string } };

// ---- SessionList.withSessionTitle(原文) ----
const withTitleJs = ts.transpileModule(fnText(listSrc, 'export function withSessionTitle(', 'SessionList.ets'), TS).outputText;
const withSessionTitle = new Function(`${withTitleJs}\nreturn withSessionTitle;`)() as <T extends { id: string; title: string }>(rows: T[], id: string, title: string) => T[];

type Posted = Array<[string, string]>;
type Reply = 'ok' | '404' | '500' | 'net';
/** 假的 AppStore:改名请求与覆盖表;内核接口按队列应答。账本是真的(三个外部动作换成假的:取列表永远拿不到) */
const buildStore = (replies: Reply[] = []): { self: any; posted: Posted; rev: () => number } => {
  const posted: Posted = [];
  let rev = 0;
  const js = ts.transpileModule(`class T {\n${methodPub(store, 'renameSession(id: string, title: string, cwd: string): Promise<RenameOutcome> {', 'AppStore.ets')}\n${methodPub(store, 'renameTitle(id: string, fallback: string): string {', 'AppStore.ets')}\n${method(store, 'notifyRename', 'AppStore.ets')}\n}`, TS).outputText;
  const T = new Function('ApiError', 'toApiError', 'RenameBody', 'RenameOutcome', 'AppStorage', `${js}\nreturn T;`)(
    ApiError, toApiError, D.RenameBody, D.RenameOutcome,
    { get: (): number => rev, setOrCreate: (_k: string, v: number): void => { rev = v; } },
  ) as new () => any;
  const self = new T();
  const ledger = new D.RenameLedger({
    list: (): Promise<null> => Promise.resolve(null),
    rename: (): Promise<boolean> => Promise.resolve(false),
    saved: (): void => {},
  });
  self.renameLedger = (): any => ledger;
  self.api = (): { postJson: (url: string, body: { title: string }) => Promise<unknown> } => ({
    postJson: (url: string, body: { title: string }): Promise<unknown> => {
      posted.push([url, body.title]);
      const r = replies.length > 0 ? replies.shift() as Reply : 'ok';
      if (r === 'ok') { return Promise.resolve({ ok: true }); }
      if (r === 'net') { return Promise.reject(new Error('boom')); }
      return Promise.reject(new ApiError(r === '404' ? 404 : 500, r === '404' ? 'not-found' : 'internal', r === '404' ? 'session not found' : 'oops', false));
    },
  });
  return { self, posted, rev: () => rev };
};
const settle = async (n = 4): Promise<void> => { for (let i = 0; i < n; i++) await new Promise<void>((r) => setTimeout(r, 0)); };

// ================= AppStore.renameSession:改名请求的三个结果 =================
test('LOC-F3v 改名成功: POST /api/sessions/<id>/rename 带新名字, 结果 saved, 覆盖表清掉, renameRev 走两步(上屏、结果)', async () => {
  const { self, posted, rev } = buildStore();
  const r = await self.renameSession('s1', '新名', 'G:\\proj');
  await settle();
  assert.equal(r.kind, 'saved');
  assert.deepEqual(posted, [['/api/sessions/s1/rename', '新名']]);
  assert.equal(self.renameTitle('s1', '内核里的'), '内核里的');
  assert.equal(rev(), 2);
});

test('LOC-F3v runtime 里还没有这个会话(404): 结果 notFound、名字留在覆盖表里、404 之后不重发(对账在 LOC-F3v2)', async () => {
  const { self, posted, rev } = buildStore(['404']);
  const r = await self.renameSession('web-abc', '第一个任务', 'G:\\proj');
  await settle();
  assert.equal(r.kind, 'notFound', '对调用方算存下');
  assert.equal(r.error, null);
  assert.equal(self.renameTitle('web-abc', '新会话'), '第一个任务', '界面上是新名字');
  assert.deepEqual(posted, [['/api/sessions/web-abc/rename', '第一个任务']], '404 之后不重发');
  assert.equal(rev(), 1, '只上屏那一步(404 不改覆盖表, 不再重发信号)');
});

test('LOC-F3v 别的失败(500 / 网络错): 结果 failed、带着错、覆盖表清掉(调用方回滚)', async () => {
  const e500 = buildStore(['500']);
  const r5 = await e500.self.renameSession('s1', 'x', '');
  await settle();
  assert.equal(r5.kind, 'failed');
  assert.equal(r5.error.status, 500);
  assert.equal(r5.error.message, 'oops');
  assert.equal(e500.self.renameTitle('s1', '旧'), '旧');
  const net = buildStore(['net']);
  const rn = await net.self.renameSession('s1', 'x', '');
  await settle();
  assert.equal(rn.kind, 'failed');
  assert.equal(rn.error.status, 0, '不是 ApiError 的按网络错算(toApiError)');
});

test('LOC-F3v 会话 id 做 URL 编码, 名字原样发出去', async () => {
  const b = buildStore();
  await b.self.renameSession('a b/c', '名 字', '');
  assert.deepEqual(b.posted, [['/api/sessions/a%20b%2Fc/rename', '名 字']]);
});

// ================= SessionList.withSessionTitle =================
test('LOC-F3v withSessionTitle: 换掉那一行的名字(新数组、新对象), 其余行原样是同一个引用;没有这一行 → 原样返回同一个数组', () => {
  const a = { id: 'a', title: '甲' };
  const b = { id: 'b', title: '乙' };
  const out = withSessionTitle([a, b], 'b', '乙二');
  assert.equal(out.length, 2);
  assert.equal(out[0], a);
  assert.notEqual(out[1], b);
  assert.deepEqual([out[1].id, out[1].title], ['b', '乙二']);
  assert.deepEqual(b, { id: 'b', title: '乙' }, '原来的对象不动');
  const rows = [a];
  assert.equal(withSessionTitle(rows, 'zzz', 'x'), rows, '没有这一行 → 原样返回同一个数组');
});

// ================= Sidebar.doRename(先上屏、失败回滚) =================
type ToastCall = { text: string; kind: string; durationMs: number };
type Host = {
  renameText: string; renameForId: string; sessions: Array<{ id: string; title: string }>;
  doRename: (id: string) => void; showToast: (text: string, kind?: string, durationMs?: number) => void;
  L: (key: string) => string; errText: (e: unknown) => string; titleOf: (id: string) => string; cwdOf: (id: string) => string;
  refresh: () => void; publishTitle: () => void; store: { renameSession: (id: string, title: string, cwd: string) => Promise<{ kind: string; error: unknown }> };
} & Record<string, unknown>;
const words = (key: string, locale: 'zh' | 'en'): string => {
  const m = [...i18nSrc.matchAll(new RegExp(`'${key.replace(/\./g, '\\.')}': '([^']*)'`, 'g'))].map((x) => x[1]);
  assert.equal(m.length, 2, `I18n.ets 里 ${key} 应有中英两行`);
  return locale === 'zh' ? m[0] : m[1];
};
type SessionLite = { id: string; title: string };
type SideRec = { toasts: ToastCall[]; posts: Array<[string, string, string]>; refreshed: number; published: number; whenResolved: SessionLite[] | undefined };
/** withSessionTitle 出来的行带全部字段(缺的是 undefined):比较时只取 id 与名字 */
const pick = (rows: SessionLite[]): Array<{ id: string; title: string }> => rows.map((x) => ({ id: x.id, title: x.title }));
const makeHost = (o: { locale?: 'zh' | 'en'; reply: 'saved' | 'notFound' | 'failed' }): { self: Host; rec: SideRec } => {
  const locale = o.locale ?? 'zh';
  const rec: SideRec = { toasts: [], posts: [], refreshed: 0, published: 0, whenResolved: undefined };
  const js = ts.transpileModule(`class T {\n${method(side, 'doRename', 'Sidebar.ets')}\n}`, TS).outputText;
  const T = new Function('withSessionTitle', 'RenameOutcome', `${js}\nreturn T;`)(withSessionTitle, D.RenameOutcome) as new () => Host;
  const self = new T();
  self.renameForId = 's1';
  self.sessions = [{ id: 's1', title: '旧名' }, { id: 's2', title: '另一个' }];
  self.showToast = (text: string, kind = 'info', durationMs = 4000): void => { rec.toasts.push({ text, kind, durationMs }); };
  self.L = (key: string): string => words(key, locale);
  self.errText = (e: unknown): string => `(${(e as { message: string }).message})`;
  self.titleOf = (id: string): string => { const r = self.sessions.find((x) => x.id === id); return r === undefined ? '' : r.title; };
  self.cwdOf = (id: string): string => (id === 's1' ? 'G:\\proj' : '');
  self.refresh = (): void => { rec.refreshed += 1; };
  self.publishTitle = (): void => { rec.published += 1; };
  self.store = {
    renameSession: (id: string, title: string, cwd: string): Promise<{ kind: string; error: unknown }> => {
      rec.posts.push([id, title, cwd]);
      rec.whenResolved = self.sessions.map((x) => ({ ...x }));
      return Promise.resolve(o.reply === 'failed' ? { kind: 'failed', error: { message: 'HTTP 500: oops' } } : { kind: o.reply, error: null });
    },
  };
  return { self, rec };
};

test('LOC-F3v 侧栏改名: 先上屏(请求发出的那一刻列表里已是新名字、标题已发布), 成功 → 提示成功 2.5 秒、刷新一次;请求带着这一行的 cwd(LOC-F3v2)', async () => {
  const { self, rec } = makeHost({ reply: 'saved' });
  self.renameText = '  新名  ';
  self.doRename('s1');
  await settle();
  assert.equal(self.renameForId, '');
  assert.deepEqual(rec.posts, [['s1', '新名', 'G:\\proj']], '线程号、名字、本地这一行的 cwd');
  assert.deepEqual(pick(rec.whenResolved ?? []), [{ id: 's1', title: '新名' }, { id: 's2', title: '另一个' }], '请求发出时列表里已是新名字');
  assert.equal(rec.published, 1, '标题发布过一次');
  assert.deepEqual(rec.toasts, [{ text: '已重命名为「新名」', kind: 'success', durationMs: 2500 }]);
  assert.equal(rec.refreshed, 1);
});

test('LOC-F3v 侧栏改名到 runtime 里还没有的会话(404): 不回滚、提示成功、刷新一次 —— 名字留在列表里', async () => {
  const { self, rec } = makeHost({ reply: 'notFound' });
  self.sessions = [{ id: 'web-1', title: '新会话' }];
  self.renameText = '第一个任务';
  self.doRename('web-1');
  await settle();
  assert.equal(self.renameForId, '');
  assert.deepEqual(pick(self.sessions), [{ id: 'web-1', title: '第一个任务' }], '没有回滚');
  assert.deepEqual(rec.toasts, [{ text: '已重命名为「第一个任务」', kind: 'success', durationMs: 2500 }]);
  assert.equal(rec.refreshed, 1);
});

test('LOC-F3v 侧栏改名失败: 回滚成原来的名字、标题再发布一次、提示失败 2.5 秒、不刷新;英文界面同', async () => {
  const zh = makeHost({ reply: 'failed' });
  zh.self.renameText = '新名';
  zh.self.doRename('s1');
  await settle();
  assert.deepEqual(pick(zh.self.sessions), [{ id: 's1', title: '旧名' }, { id: 's2', title: '另一个' }], '回滚');
  assert.deepEqual(pick(zh.rec.whenResolved ?? []), [{ id: 's1', title: '新名' }, { id: 's2', title: '另一个' }], '回滚之前先上屏过');
  assert.equal(zh.rec.published, 2);
  assert.deepEqual(zh.rec.toasts, [{ text: '重命名失败:(HTTP 500: oops)', kind: 'error', durationMs: 2500 }]);
  assert.equal(zh.rec.refreshed, 0);
  const en = makeHost({ locale: 'en', reply: 'failed' });
  en.self.sessions = [{ id: 's1', title: 'Old' }];
  en.self.renameText = 'New';
  en.self.doRename('s1');
  await settle();
  assert.deepEqual(en.rec.toasts, [{ text: 'Rename failed: (HTTP 500: oops)', kind: 'error', durationMs: 2500 }]);
  assert.deepEqual(pick(en.self.sessions), [{ id: 's1', title: 'Old' }]);
});

test('LOC-F3v 侧栏改名: 空名 / 与现名相同 → 不发请求、不提示、列表不动', async () => {
  const blank = makeHost({ reply: 'saved' });
  blank.self.renameText = '   ';
  blank.self.doRename('s1');
  await settle();
  assert.equal(blank.self.renameForId, '');
  assert.deepEqual(blank.rec.posts, []);
  assert.deepEqual(blank.rec.toasts, []);
  assert.deepEqual(blank.self.sessions[0], { id: 's1', title: '旧名' });
  const same = makeHost({ reply: 'saved' });
  same.self.renameText = ' 旧名 ';
  same.self.doRename('s1');
  await settle();
  assert.deepEqual(same.rec.posts, []);
  assert.deepEqual(same.rec.toasts, []);
});

// ================= 源码钉 =================
test('LOC-F3v 源码钉: 侧栏的行与占位行走覆盖表;renameRev 一动就重发标题;AppStore 引入账本、不再有旧的按线程号补存;旧的内联 RenameBody 删掉', () => {
  assert.ok(side.includes("r.title = this.store.renameTitle(s.id, r.title)"), 'buildRows: 覆盖表里的名字优先');
  assert.ok(side.includes("this.store.renameTitle(this.activeId ?? '', this.L('side.newTitle'))"), '占位行');
  assert.ok(side.includes("@StorageProp('renameRev') @Watch('onRenameRev') renameRev: number = 0"), '信号');
  assert.ok(side.includes('private onRenameRev(): void {\n    this.publishTitle()\n  }'), '信号一动就重发标题');
  assert.equal(side.includes('class RenameBody'), false, '旧的内联请求体删掉(改名的请求在 AppStore 里)');
  assert.equal(hits(side, /postJson<[^>]*>\('\/api\/sessions\/' \+ encodeURIComponent\(id\) \+ '\/rename'/), 0, '侧栏不再自己发改名请求');
  assert.ok(store.includes("import { ApiClient, ApiLike, ApiError, toApiError } from '../net/ApiClient'"), '引入 ApiError / toApiError');
  assert.ok(store.includes("import { RenameLedger, RenameLedgerDeps, RenameOutcome, RenameBody } from './RenameDefer'"), '引入 RenameLedger');
  assert.ok(store.includes('private renameLedgerBox: RenameLedger | null = null'), '账本的字段');
  assert.equal(store.includes('flushPendingRename'), false, 'LOC-F3v2: 旧的按线程号补存删干净了');
  assert.equal(store.includes('renameDefer'), false, 'LOC-F3v2: 旧的 RenameDefer 没有残留');
  assert.ok(store.includes("AppStorage.setOrCreate('renameRev', (AppStorage.get<number>('renameRev') ?? 0) + 1)"), '信号');
  assert.ok(listSrc.includes('export function withSessionTitle(rows: SessionInfo[], id: string, title: string): SessionInfo[] {'), 'withSessionTitle');
  assert.ok(side.includes('withNewSessionRow, withSessionTitle, withRenameTitles } from \'../model/SessionList\''), '侧栏引入 withSessionTitle / withRenameTitles');
});
