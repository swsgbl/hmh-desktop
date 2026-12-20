// LOC-F3r:归档 / 移到废纸篓动的是当前打开的会话时, 主区要离开它(Windows App.tsx sessionOp, 基准 3258367 L527-538):
//   成功 → 列表去掉它;动的是当前会话 → setActiveSession('') + setItems([]) + leaveSession();toast(「已归档 id」/「已移入回收站 id(可从
//   sessions/trash 恢复)」, success);失败 → toast(error, error)。
//   改前(HEAD cd55f93)在取证机上用真实会话实测(2026-12-18):归档当前会话 → 列表里没了它, 主区还停在它的消息上, 当前会话不变, 没有提示;
//   移到废纸篓 → 当前会话清了, 主区仍显示它的消息;提示一律按 info 渲染, 文案也不是 Windows 的原话。
//   深开鸿的写法都在 Sidebar.ets:三个入口(行内按钮 / 长按菜单 / 工具栏文档菜单)汇到 doArchive / doDelete, 成功 → afterSessionOp(op, id)。
//   页面是 struct, 宿主机跑不了;这份测试把那五个方法原文取出来(doExport / showToast / doArchive / doDelete / afterSessionOp),
//   用 typescript 转译后装进一个类, 在假对象上真跑(仓库里 toolbar-biz / locf3h 的测试也是从源码取函数执行)。宿主机跑。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const side = lf(join(etsDir, 'pages', 'Sidebar.ets'));
const index = lf(join(etsDir, 'pages', 'Index.ets'));
const i18n = lf(join(etsDir, 'model', 'I18n.ets'));
const mirror = lf(join(here, 'i18n-dict.ts'));

/** 跳过一个字符串(从引号起到配对的引号止;反斜杠转义的不算) */
function skipString(src: string, i: number, quote: string): number {
  let j = i + 1;
  for (; j < src.length; j++) {
    if (src[j] === '\\') j++;
    else if (src[j] === quote) return j;
  }
  return src.length - 1;
}
/** 取出 struct 里的一个方法(从行首的 `  private name(` 到配平的 `}`);字符串与注释里的花括号不算(模板字符串里的 ${ } 不在这几个方法里出现) */
function method(src: string, name: string): string {
  const head = `\n  private ${name}(`;
  const at = src.indexOf(head);
  assert.ok(at >= 0, `Sidebar.ets 缺方法 ${name}`);
  assert.equal(src.indexOf(head, at + 1), -1, `Sidebar.ets 里 ${name} 不止一个`);
  let depth = 0;
  for (let i = src.indexOf('{', at); i < src.length; i++) {
    const ch = src[i];
    const nx = src[i + 1];
    if (ch === '/' && nx === '/') { i = src.indexOf('\n', i); continue; }
    if (ch === '/' && nx === '*') { i = src.indexOf('*/', i) + 1; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { i = skipString(src, i, ch); continue; }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) return src.slice(at + 1, i + 1); }
  }
  throw new Error(`Sidebar.ets 的 ${name} 没有配平`);
}
/** 词典的一张表(从 `const <名>: Record<string, string> = {` 到下一行的 `}`) */
function block(dict: string, name: string): string {
  const start = dict.indexOf(`const ${name}: Record<string, string> = {`);
  assert.ok(start >= 0, `词典缺 const ${name}`);
  const end = dict.indexOf('\n}', start);
  assert.ok(end > start, `词典 ${name} 表没有闭合`);
  return dict.slice(start, end);
}
/** 一条词条的值(带引号的键恰好出现一次才取;转义还原) */
function entry(dict: string, key: string): string {
  const hits = [...dict.matchAll(new RegExp(`'${key.replace(/\./g, '\\.')}': '((?:[^'\\\\]|\\\\.)*)'`, 'g'))];
  assert.equal(hits.length, 1, `词条 ${key} 应恰好一条, 看到 ${hits.length}`);
  return hits[0][1].replace(/\\(.)/g, '$1');
}
const count = (dict: string, key: string): number => [...dict.matchAll(new RegExp(`'${key.replace(/\./g, '\\.')}':`, 'g'))].length;

// ---- 从源码取出五个方法, 转译成能跑的类 ----
const NAMES = ['doExport', 'showToast', 'doArchive', 'doDelete', 'afterSessionOp'];
const classSrc = `class T {\n${NAMES.map((n) => method(side, n)).join('\n')}\n}`;
const js = ts.transpileModule(classSrc, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;

type Rec = { toasts: Array<[string, string]>; sse: string[]; posts: string[]; refreshed: number };
type Opts = { activeId: string; locale: 'zh' | 'en'; reply?: string };
type Host = {
  activeId: string;
  doArchive: (id: string) => void;
  doDelete: (id: string) => void;
  afterSessionOp: (op: string, id: string) => void;
  doExport: (id: string) => void;
  showToast: (text: string, kind?: string) => void;
} & Record<string, unknown>;
/** 假的宿主:词典读真实的 I18n.ets, 内核接口按 reply 应答(不给 = 成功), 提示 / 流 / 刷新都只记录 */
function makeHost(o: Opts): { self: Host; rec: Rec } {
  const rec: Rec = { toasts: [], sse: [], posts: [], refreshed: 0 };
  const T = new Function('toast', 'exportSessionMarkdown', 'exportToastText', `${js}\nreturn T;`)(
    (text: string, kind: string): void => { rec.toasts.push([text, kind]); },
    (): Promise<void> => Promise.reject(new Error('picker cancelled')),
    (): string => '导出失败:x',
  ) as new () => Host;
  const self = new T();
  self.activeId = o.activeId;
  self.locale = o.locale;
  self.L = (key: string): string => entry(block(i18n, o.locale), key);
  self.errText = (e: unknown): string => (e as Error).message;
  self.refresh = (): void => { rec.refreshed += 1; };
  self.store = {
    api: (): { postJson: (url: string) => Promise<unknown> } => ({
      postJson: (url: string): Promise<unknown> => {
        rec.posts.push(url);
        return o.reply === undefined ? Promise.resolve({ ok: true }) : Promise.reject(new Error(o.reply));
      },
    }),
    startSse: (s: string): void => { rec.sse.push(s); },
  };
  return { self, rec };
}
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const OP = { doArchive: ['archive', '/archive', 'side.archived'], doDelete: ['delete', '/delete', 'side.trashDone'] } as const;

test('LOC-F3r 词典: side.archived / side.trashDone 中英各一条, 原话 = Windows i18n.ts(L66-67 / L649-650)', () => {
  const zh = block(i18n, 'zh');
  const en = block(i18n, 'en');
  for (const k of ['side.archived', 'side.trashDone']) {
    assert.equal(count(zh, k), 1, `zh 里 ${k} 应恰好一条`);
    assert.equal(count(en, k), 1, `en 里 ${k} 应恰好一条`);
  }
  assert.equal(entry(zh, 'side.archived'), '已归档 {id}');
  assert.equal(entry(zh, 'side.trashDone'), '已移入回收站 {id}(可从 sessions/trash 恢复)');
  assert.equal(entry(en, 'side.archived'), 'Archived {id}');
  assert.equal(entry(en, 'side.trashDone'), 'Moved {id} to trash (recoverable from sessions/trash)');
});

test('LOC-F3r 词条镜像(tests/i18n-dict.ts)里这两条与 I18n.ets 相同', () => {
  for (const loc of ['zh', 'en']) for (const k of ['side.archived', 'side.trashDone']) {
    assert.equal(entry(block(mirror, loc), k), entry(block(i18n, loc), k), `${loc} ${k}`);
  }
});

test('LOC-F3r 文案套上会话 id 之后与 Windows 的模板逐字相同(中英 × 归档 / 废纸篓 × 四种会话 id)', () => {
  const win = {
    zh: { 'side.archived': (id: string): string => `已归档 ${id}`, 'side.trashDone': (id: string): string => `已移入回收站 ${id}(可从 sessions/trash 恢复)` },
    en: { 'side.archived': (id: string): string => `Archived ${id}`, 'side.trashDone': (id: string): string => `Moved ${id} to trash (recoverable from sessions/trash)` },
  } as const;
  for (const id of ['a', '2026-12-12T17-15-50-pi9brz', 'web-lq1x2zz', 'a.b:c d']) {
    for (const loc of ['zh', 'en'] as const) for (const k of ['side.archived', 'side.trashDone'] as const) {
      assert.equal(entry(block(i18n, loc), k).replace('{id}', id), win[loc][k](id), `${loc} ${k} ${id}`);
    }
  }
});

test('LOC-F3r 归档 / 移到废纸篓动的是当前打开的会话: 请求 → 提示带 id(success)→ 当前会话置空 + 换成空流 → 刷新列表', async () => {
  for (const [name, [op, tail, key]] of Object.entries(OP)) {
    const { self, rec } = makeHost({ activeId: 'a', locale: 'zh' });
    self[name as 'doArchive' | 'doDelete']('a');
    await settle();
    assert.deepEqual(rec.posts, [`/api/sessions/a${tail}`], `${op}: 请求`);
    assert.deepEqual(rec.toasts, [[entry(block(i18n, 'zh'), key).replace('{id}', 'a'), 'success']], `${op}: 提示`);
    assert.equal(self.activeId, '', `${op}: 当前会话置空(Windows setActiveSession(''))`);
    assert.deepEqual(rec.sse, [''], `${op}: 换成空流(Windows setItems([]) + leaveSession())`);
    assert.equal(rec.refreshed, 1, `${op}: 刷新列表`);
  }
});

test('LOC-F3r 动的不是当前打开的会话: 只提示与刷新, 当前会话与主区不动', async () => {
  for (const [name] of Object.entries(OP)) {
    const { self, rec } = makeHost({ activeId: 'b', locale: 'zh' });
    self[name as 'doArchive' | 'doDelete']('a');
    await settle();
    assert.equal(rec.toasts.length, 1, `${name}: 一条提示`);
    assert.equal(rec.toasts[0][1], 'success', `${name}: success`);
    assert.equal(self.activeId, 'b', `${name}: 当前会话不变`);
    assert.deepEqual(rec.sse, [], `${name}: 主区不动`);
    assert.equal(rec.refreshed, 1, `${name}: 刷新列表`);
  }
});

test('LOC-F3r 失败(内核拒绝): error 提示原话, 当前会话、主区、列表都不动(归档不再静默吞错)', async () => {
  for (const [name] of Object.entries(OP)) {
    const { self, rec } = makeHost({ activeId: 'a', locale: 'zh', reply: 'HTTP 404: session not found' });
    self[name as 'doArchive' | 'doDelete']('a');
    await settle();
    assert.deepEqual(rec.toasts, [['HTTP 404: session not found', 'error']], `${name}: 提示`);
    assert.equal(self.activeId, 'a', `${name}: 当前会话不变`);
    assert.deepEqual(rec.sse, [], `${name}: 主区不动`);
    assert.equal(rec.refreshed, 0, `${name}: 不刷新`);
  }
});

test('LOC-F3r 会话 id 先转义再拼地址, 提示里是不转义的原 id', async () => {
  const { self, rec } = makeHost({ activeId: 'a/b c', locale: 'zh' });
  self.doArchive('a/b c');
  await settle();
  assert.deepEqual(rec.posts, ['/api/sessions/a%2Fb%20c/archive']);
  assert.deepEqual(rec.toasts, [['已归档 a/b c', 'success']]);
  assert.equal(self.activeId, '');
});

test('LOC-F3r 英文界面: Archived id / Moved id to trash (recoverable from sessions/trash)', async () => {
  const a = makeHost({ activeId: 'x1', locale: 'en' });
  a.self.doArchive('x1');
  await settle();
  assert.deepEqual(a.rec.toasts, [['Archived x1', 'success']]);
  const d = makeHost({ activeId: 'x2', locale: 'en' });
  d.self.doDelete('x2');
  await settle();
  assert.deepEqual(d.rec.toasts, [['Moved x2 to trash (recoverable from sessions/trash)', 'success']]);
});

test('LOC-F3r 提示条走 components/Toast 的 toast(text, kind);导出失败是 error(Windows exportSession L433)', async () => {
  assert.ok(side.includes("import { toast } from '../components/Toast'\n"), 'Sidebar.ets 应引入 components/Toast 的 toast');
  const helper = method(side, 'showToast');
  assert.ok(helper.includes('kind: string = \'info\''), '辅助方法的缺省种类是 info');
  assert.ok(helper.includes('toast(text, kind, durationMs)'), '辅助方法把种类与时长原样交给 toast()(时长参数是 LOC-F3s 加的)');
  assert.equal(helper.includes('toastText'), false, '辅助方法不再走旧信号');
  const { self, rec } = makeHost({ activeId: 'a', locale: 'zh' });
  self.showToast('只是一条提示');
  assert.deepEqual(rec.toasts, [['只是一条提示', 'info']], '不写种类 = info');
  self.doExport('a');
  await settle();
  assert.deepEqual(rec.toasts.slice(1), [['导出失败:x', 'error']], '导出失败 = error');
});

test('LOC-F3r 三个入口都汇到这两个方法, 旧的直接处理已撤掉', () => {
  assert.match(side, /else if \(ctx === 'archive'\) \{\s*this\.doArchive\(id\)/, '长按菜单 → 归档');
  assert.match(side, /else if \(ctx === 'delete'\) \{\s*this\.doDelete\(id\)/, '长按菜单 → 移到废纸篓');
  assert.match(side, /onArchive: \(id: string\): void => \{ this\.doArchive\(id\) \}/, '行内按钮 → 归档');
  assert.match(side, /onTrash: \(id: string\): void => \{ this\.doDelete\(id\) \}/, '行内按钮 → 移到废纸篓');
  assert.match(side, /else if \(act === 'archive'\) \{\s*this\.doArchive\(id\)/, '工具栏文档菜单 → 归档');
  assert.ok(index.includes("if (v === 'doc:rename' || v === 'doc:export' || v === 'doc:archive') {"), 'Index 把文档菜单的动作转给侧栏');
  assert.equal(side.includes('this.toast('), false, '旧的辅助方法 toast() 没有调用方了');
  assert.equal(side.includes("this.L('side.trashDone'))"), false, '旧的「已移到废纸篓」直接提示已撤掉');
  assert.equal(/if \(this\.activeId === id\) \{ this\.activeId = '' \}/.test(side), false, '旧的「只置空当前会话」已撤掉');
});

test('LOC-F3r 检查器自检: 取方法(字符串 / 注释里的花括号不算)、取词条(转义)在样例上的结果', () => {
  const sample = [
    'struct S {',
    '  private a(x: string): string {',
    "    // 注释里的 { 不算",
    "    const s = '}\"'; /* 块注释 } */ return s + x",
    '  }',
    '  private b(): void {',
    '    if (true) { this.x = 1 }',
    '  }',
    '}',
  ].join('\n');
  assert.equal(method(sample, 'a'), "  private a(x: string): string {\n    // 注释里的 { 不算\n    const s = '}\"'; /* 块注释 } */ return s + x\n  }");
  assert.equal(method(sample, 'b'), "  private b(): void {\n    if (true) { this.x = 1 }\n  }");
  assert.throws(() => method(sample, 'c'), /缺方法 c/);
  const twice = `${sample}\n${sample}`;
  assert.throws(() => method(twice, 'a'), /不止一个/);
  const dict = "const zh: Record<string, string> = {\n  'a.b': 'x \\' y', 'a.c': 'plain',\n}\nconst en: Record<string, string> = {\n  'a.b': 'z',\n}";
  const zhb = block(dict, 'zh');
  const enb = block(dict, 'en');
  assert.equal(entry(zhb, 'a.b'), "x ' y");
  assert.equal(entry(zhb, 'a.c'), 'plain');
  assert.equal(entry(enb, 'a.b'), 'z');
  assert.throws(() => entry(dict, 'a.b'), /应恰好一条, 看到 2/, '两张表合在一起取 = 两条, 要拒绝');
  assert.equal(count(dict, 'a.b'), 2, '两张表里各一条');
  assert.equal(count(enb, 'a.b'), 1);
  assert.equal(count(zhb, 'a.b'), 1);
  assert.equal(count(enb, 'a.c'), 0);
  // 真实源码取出来的五个方法:转译之后不留类型标注, 都挂在类上
  for (const n of NAMES) assert.ok(method(side, n).startsWith(`  private ${n}(`), `${n} 的开头`);
  assert.equal(/\bprivate\b/.test(js), false, '转译后不该再有 private');
  assert.equal(/[A-Za-z_)]\s*:\s*(string|object|Object|void)\b/.test(js), false, `转译后不该再有类型标注:\n${js}`);
  const K = new Function(`${js}\nreturn T;`)() as new () => Record<string, unknown>;
  assert.equal(typeof new K().afterSessionOp, 'function', '转译后的类上有 afterSessionOp');
});
