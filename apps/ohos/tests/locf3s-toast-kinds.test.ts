// LOC-F3s: 提示条的种类与时长逐处对齐 Windows(基准 ui/apple-design 7923180, apps/desktop/renderer/src)。
//   Windows 带种类的 toast 调用共 26 处(App.tsx 23 + 组件 3);深开鸿这边到 LOC-F3r 为止, 提示条分两路:
//   新信号 components/Toast 的 toast(text, kind, durationMs) 带种类与时长;旧信号 toastText / toastRev 一律按 info 4 秒渲染。
//   改前(HEAD e028157)还有 6 个文件 7 处在发旧信号(GroupCell 复制、FilesPane 添加工作区失败 / 浏览说明、PickDir 报错、
//   ExportBiz 导出、WorkspacePane.showToast、Sidebar 的 tb.wsAddHint);Markdown / CodeBlock 复制走默认 4 秒(Windows 是 2.5 秒);
//   Index 的「已是最新版本」是 success(Windows App.tsx L748 是 info);Sidebar.doRename 成功没提示、失败静默
//   (Windows App.tsx L558-562: 「已重命名为「t」」/「重命名失败:e」, success / error, 2.5 秒; 空名 / 与现名相同 → 不发请求也不提示)。
//   页面是 struct, 宿主机跑不了;这份测试钉住每一处的调用写法, 并把 Sidebar 的 doRename / showToast 原文取出来、转译后在假对象上真跑
//   (做法同 tests/locf3r-session-op.test.ts)。宿主机跑。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const side = lf(join(etsDir, 'pages', 'Sidebar.ets'));
const i18n = lf(join(etsDir, 'model', 'I18n.ets'));
const TOAST_FILE = join('components', 'Toast.ets');
const rel = (p: string): string => relative(etsDir, p).replace(/\\/g, '/');

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else if (name.endsWith('.ets')) out.push(p);
  }
  return out;
}

/** 跳过一个字符串(从引号起到配对的引号止;反斜杠转义的不算) */
function skipString(src: string, i: number, quote: string): number {
  let j = i + 1;
  for (; j < src.length; j++) {
    if (src[j] === '\\') j++;
    else if (src[j] === quote) return j;
  }
  return src.length - 1;
}
/** 取出 struct 里的一个方法(从行首的 `  private name(` 到配平的 `}`);字符串与注释里的花括号不算 */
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
/** 去掉注释(块注释整段;行注释 = 不在引号 / 冒号后面的 // 到行尾, 这样 'http://…' 里的 // 不算) */
const stripComments = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"])\s*\/\/.*$/gm, '$1');
/** 源码里每一次 toast(…) 调用的实参(按配平的括号切;字符串里的括号与逗号不算) */
function toastCalls(src: string): string[][] {
  const out: string[][] = [];
  const re = /(^|[^\w.$])toast\(/g;
  for (let m = re.exec(src); m !== null; m = re.exec(src)) {
    const open = m.index + m[0].length - 1;
    let depth = 1;
    let arg = '';
    const args: string[] = [];
    let closed = -1;
    for (let i = open + 1; i < src.length; i++) {
      const ch = src[i];
      if (ch === "'" || ch === '"' || ch === '`') { const end = skipString(src, i, ch); arg += src.slice(i, end + 1); i = end; continue; }
      if (ch === '(' || ch === '[' || ch === '{') { depth++; arg += ch; continue; }
      if (ch === ')' || ch === ']' || ch === '}') {
        depth--;
        if (depth === 0) { closed = i; break; }
        arg += ch;
        continue;
      }
      if (ch === ',' && depth === 1) { args.push(arg.trim()); arg = ''; continue; }
      arg += ch;
    }
    assert.ok(closed > open, 'toast( 的括号没有配平');
    if (arg.trim() !== '' || args.length > 0) args.push(arg.trim());
    out.push(args);
  }
  return out;
}

// ---- 从源码取出两个方法, 转译成能跑的类 ----
const classSrc = `class T {\n${method(side, 'doRename')}\n${method(side, 'showToast')}\n}`;
const js = ts.transpileModule(classSrc, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;

type ToastCall = { text: string; kind: string; durationMs: number };
type RenameHost = {
  renameText: string;
  renameForId: string;
  doRename: (id: string) => void;
  showToast: (text: string, kind?: string, durationMs?: number) => void;
  L: (key: string) => string;
  errText: (e: unknown) => string;
  titleOf: (id: string) => string;
  refresh: () => void;
  sessions: Array<{ id: string; title: string }>;
  publishTitle: () => void;
  store: { renameSession: (id: string, title: string) => Promise<{ kind: string; error: unknown }> };
} & Record<string, unknown>;
/** 假的宿主:词典读真实的 I18n.ets, 内核接口按 reply 应答(不给 = 成功), 提示 / 请求 / 刷新都只记录 */
function makeHost(o: { locale: 'zh' | 'en'; current: string; reply?: string }): { self: RenameHost; rec: { toasts: ToastCall[]; posts: Array<[string, string]>; refreshed: number } } {
  const rec = { toasts: [] as ToastCall[], posts: [] as Array<[string, string]>, refreshed: 0 };
  // LOC-F3v: 改名的请求搬进了 AppStore.renameSession, 侧栏只管先上屏 / 回滚 / 提示 —— 这里把那几样的假件给它
  const T = new Function('toast', 'withSessionTitle', 'RenameOutcome', `${js}\nreturn T;`)(
    (text: string, kind: string, durationMs: number): void => { rec.toasts.push({ text, kind, durationMs }); },
    (rows: Array<{ id: string; title: string }>, id: string, title: string): Array<{ id: string; title: string }> => rows.map((r) => (r.id === id ? { ...r, title } : r)),
    class RenameOutcome { kind: string = ''; error: unknown = null; },
  ) as new () => RenameHost;
  const self = new T();
  self.renameForId = 's1';
  self.sessions = [{ id: 's1', title: o.current }];
  self.publishTitle = (): void => {};
  self.L = (key: string): string => entry(block(i18n, o.locale), key);
  self.errText = (e: unknown): string => (e as Error).message;
  self.titleOf = (id: string): string => (id === 's1' ? o.current : '');
  self.cwdOf = (): string => 'G:\\proj';   // LOC-F3v2: 改名请求带上这一行的 cwd(对账要用)
  self.refresh = (): void => { rec.refreshed += 1; };
  // 记下 [会话 id, 名字];不给 reply = saved, 给了 = failed(URL 编码在 AppStore 里, 由 locf3v-rename-defer.test.ts 钉)
  self.store = {
    renameSession: (id: string, title: string): Promise<{ kind: string; error: unknown }> => {
      rec.posts.push([id, title]);
      return o.reply === undefined ? Promise.resolve({ kind: 'saved', error: null }) : Promise.resolve({ kind: 'failed', error: new Error(o.reply) });
    },
  };
  return { self, rec };
}
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

// ---------------- 旧信号绝迹 ----------------

test('LOC-F3s 旧信号绝迹: 写 toastText 的地方一个不剩;写 toastRev 的只剩 components/Toast.ets(新信号也靠它触发重绘)', () => {
  const files = walk(etsDir);
  for (const f of ['pages/Sidebar.ets', 'pages/Index.ets', 'pages/WorkspacePane.ets', 'components/GroupCell.ets', 'components/FilesPane.ets',
    'components/stream/Markdown.ets', 'components/stream/CodeBlock.ets', 'model/ExportBiz.ets', 'model/PickDir.ets', 'model/I18n.ets']) {
    assert.ok(files.includes(join(etsDir, f)), `ets 目录下缺 ${f}`);
  }
  const textWriters = files.filter((p) => /setOrCreate\('toastText'/.test(lf(p)));
  assert.deepEqual(textWriters.map(rel), []);
  const revWriters = files.filter((p) => /setOrCreate\('toastRev'/.test(lf(p)));
  assert.deepEqual(revWriters.map(rel), [TOAST_FILE.replace(/\\/g, '/')]);
  assert.ok(/setOrCreate\('toastReq'/.test(lf(join(etsDir, TOAST_FILE))), '新信号仍由 components/Toast.ets 发');
});

test('LOC-F3s 不带种类的 toast() 只剩两处说明(Windows 没有对应的提示条): 添加工作区说明、远程模式下的浏览说明', () => {
  const plain: string[] = [];
  let calls = 0;
  for (const p of walk(etsDir)) {
    if (p.endsWith(TOAST_FILE)) continue;
    const src = stripComments(lf(p));
    for (const args of toastCalls(src)) {
      calls += 1;
      // LOC-F3u: 实参最多 6 个(第六个 = 点动作钮时写进信号键的值; 只有别的会话的审批提示条用)
      assert.ok(args.length >= 1 && args.length <= 6, `${rel(p)}: toast() 的实参 ${args.length} 个: ${args.join(' | ')}`);
      if (args.length === 1) plain.push(`${rel(p)}: ${args[0]}`);
    }
  }
  assert.ok(calls >= 10, `toast() 的调用数(${calls})不对劲`);
  assert.deepEqual(plain.sort(), [
    `components/FilesPane.ets: this.L('dock.browseHint')`,
    `pages/Sidebar.ets: this.L('tb.wsAddHint')`,
  ]);
});

// ---------------- 逐处钉住(文件, 正则, 说明) ----------------

const PINS: Array<[string, RegExp, string]> = [
  ['pages/Sidebar.ets', /private showToast\(text: string, kind: string = 'info', durationMs: number = 4000\): void \{\n\s+toast\(text, kind, durationMs\)\n\s+\}/, '侧栏的辅助方法带时长'],
  ['pages/Sidebar.ets', /const title = this\.renameText\.trim\(\)\.slice\(0, 120\)/, '重命名: 名字 = 两头去空白后的前 120 个字符'],
  ['pages/Sidebar.ets', /if \(title === '' \|\| title === this\.titleOf\(id\)\) \{ return \}/, '重命名: 空名 / 与现名相同 → 不发请求'],
  ['pages/Sidebar.ets', /this\.showToast\(this\.L\('side\.renamed'\)\.replace\('\{t\}', title\), 'success', 2500\)/, '重命名成功: success 2.5 秒'],
  ['pages/Sidebar.ets', /this\.showToast\(this\.L\('side\.renameFailed'\)\.replace\('\{e\}', r\.error !== null \? this\.errText\(r\.error\) : ''\), 'error', 2500\)/, '重命名失败: error 2.5 秒(LOC-F3v: 请求在 AppStore 里, 结果经 RenameOutcome 回来)'],
  ['pages/Sidebar.ets', /toast\(this\.L\('tb\.wsAddHint'\)\)/, '添加工作区的说明: info'],
  ['pages/Sidebar.ets', /this\.showToast\(this\.L\(key\)\.replace\('\{id\}', id\), 'success'\)/, '归档 / 移到回收站: success(LOC-F3r)'],
  ['pages/Index.ets', /this\.showToast\(this\.L\('tb\.upToDate'\)\.replace\('\{v\}', cur\), 'info'\)/, '已是最新版本: info(Windows App.tsx L748)'],
  ['pages/Index.ets', /this\.showToast\(this\.L\('tb\.updateFail'\), 'error'\)/, '检查更新失败: error'],
  // OUPD1(2026-12-31):有新版不再用带动作的提示条 —— 直接弹「复制安装命令」的对话框(这个平台没有应用内装包的接口);
  //   2027-01-01 精简:连那一句提示也不弹了(对话框标题带新版本号、正文带当前版本号, 提示条叠在它上面是重复的)
  ['pages/Index.ets', /this\.updCur = cur\n\s+this\.updOpen = true/, '有新版: 直接开对话框'],
  ['pages/Index.ets', /this\.updCur = cur\n\s+this\.updOpen = true[\s\S]*?this\.showToast\(this\.L\('tb\.upToDate'\)/, '有新版那一条路上没有提示条(只有「已是最新版本」那一支弹)'],
  ['pages/Index.ets', /if \(this\.updOpen\) \{ want\.push\('upd'\) \}\n[\s\S]*?else if \(id === 'upd'\) \{ this\.updOpen = false \}/, 'Esc 层栈里有更新对话框这一层(Esc 先关它)'],
  ['pages/Index.ets', /\bUpdateDialog\(\{/, '更新对话框画在根层'],
  ['components/GroupCell.ets', /import \{ toast \} from '\.\/Toast'/, '导入 toast'],
  ['components/GroupCell.ets', /toast\(ok \? this\.L\('dock\.copiedPrefix'\) \+ this\.text : this\.L\('dock\.copyFailed'\), ok \? 'success' : 'error', ok \? 2500 : 4000\)/, '检查器里复制: 成功 success 2.5 秒 / 失败 error 4 秒(Windows Inspector.tsx L89-90)'],
  ['components/FilesPane.ets', /import \{ toast \} from '\.\/Toast'/, '导入 toast'],
  ['components/FilesPane.ets', /toast\(this\.L\('dock\.addWsFailedPrefix'\) \+ msg, 'error'\)/, '添加工作区失败: error(Windows App.tsx L590)'],
  ['components/FilesPane.ets', /toast\(this\.L\('dock\.browseHint'\)\)/, '远程模式下的浏览说明: info(本平台独有)'],
  ['components/stream/Markdown.ets', /toast\(t\('stream\.linkCopied', this\.locale === 'en' \? 'en' : 'zh'\), 'success', 2500\)/, '拷贝链接成功: 2.5 秒'],
  ['components/stream/Markdown.ets', /toast\(t\('stream\.copyFailed', this\.locale === 'en' \? 'en' : 'zh'\), 'error', 2500\)/, '拷贝链接失败: 2.5 秒'],
  ['components/stream/CodeBlock.ets', /toast\(t\('stream\.codeCopied', this\.locale === 'en' \? 'en' : 'zh'\), 'success', 2500\)/, '拷贝代码成功: 2.5 秒'],
  ['components/stream/CodeBlock.ets', /toast\(t\('stream\.copyFailed', this\.locale === 'en' \? 'en' : 'zh'\), 'error', 2500\)/, '拷贝代码失败: 2.5 秒'],
  ['model/ExportBiz.ets', /import \{ toast \} from '\.\.\/components\/Toast'/, '导入 toast'],
  ['model/ExportBiz.ets', /const say = \(ok: boolean, s: string\): void => \{\n\s+toast\(exportToastText\(ok, s, loc\), ok \? 'success' : 'error'\)\n\s+\}/, '导出: 成功 success / 失败 error(Windows App.tsx L431/433)'],
  ['model/PickDir.ets', /import \{ toast \} from '\.\.\/components\/Toast'/, '导入 toast'],
  ['model/AppStore.ets', /import \{ toast \} from '\.\.\/components\/Toast'/, '导入 toast(LOC-F3u)'],
  ['model/AppStore.ets', /toast\(t\('toast\.approval', loc\(\)\)\.replace\('\{tool\}', n\.tool\), 'warning', 4000, t\('toast\.viewSession', loc\(\)\), 'toastOpenSession', n\.sessionId\)/, '别的会话在等批准的提示条: warning 4 秒带「查看」(LOC-F3u, Windows App.tsx L299-302)'],
  ['model/PickDir.ets', /function notice\(text: string, kind: string = 'info'\): void \{\n\s+toast\(text, kind\)\n\}/, '局部提示函数带种类'],
  ['model/PickDir.ets', /notice\('此目录不在用户文件区[^\n]*, 'error'\)/, '选出来的目录换算不了: error(本平台独有)'],
  ['pages/WorkspacePane.ets', /private showToast\(text: string, kind: string = 'info'\): void \{\n\s+toast\(text, kind\)\n\s+\}/, '输入卡的辅助方法带种类'],
  ['pages/WorkspacePane.ets', /this\.showToast\(this\.L\('comp\.folderAdded'\)\.replace\('\{n\}', wsNameOf\(p\)\), 'success'\)/, '添加工作区成功: success(Windows App.tsx L897)'],
  ['pages/WorkspacePane.ets', /this\.showToast\(this\.L\('dock\.addWsFailedPrefix'\) \+ r\.error, 'error'\)/, '添加工作区失败: error(Windows App.tsx L899)'],
];
for (const [file, re, why] of PINS) {
  test(`LOC-F3s ${file}: ${why}`, () => {
    const src = lf(join(etsDir, file));
    assert.equal([...src.matchAll(new RegExp(re.source, 'g'))].length, 1, `${file} 里这一处应恰好出现一次`);
  });
}

test('LOC-F3s model/ExportBiz.ets: 导出的六个结果都经 say(…) 发, 种类 = 成功 success / 失败 error; 不再有与导入同名的局部 toast', () => {
  const src = stripComments(lf(join(etsDir, 'model', 'ExportBiz.ets')));
  assert.equal(/const toast = /.test(src), false, '局部常量 toast 还在');
  assert.deepEqual(toastCalls(src), [['exportToastText(ok, s, loc)', "ok ? 'success' : 'error'"]]);
  const says = [...src.matchAll(/\bsay\((true|false), /g)].map((m) => m[1]);
  assert.deepEqual(says, ['false', 'false', 'true', 'false', 'true', 'false']);
});

test('LOC-F3s model/PickDir.ets: 局部提示函数只在换算不了的那一处调用, 带 error', () => {
  const src = stripComments(lf(join(etsDir, 'model', 'PickDir.ets')));
  assert.equal(/function toast\(/.test(src), false, '局部函数 toast 还在');
  assert.deepEqual(toastCalls(src), [['text', 'kind']]);
  assert.equal([...src.matchAll(/\bnotice\(/g)].length, 2, 'notice( 应出现两次: 定义一次、调用一次');
});

// ---------------- 词典 ----------------

test('LOC-F3s 词典: side.renamed / side.renameFailed 中英各一条, 原话 = Windows i18n.ts(L72-73 / L654-655)', () => {
  const zh = block(i18n, 'zh');
  const en = block(i18n, 'en');
  for (const k of ['side.renamed', 'side.renameFailed']) {
    assert.equal(count(zh, k), 1, `zh 里 ${k} 应恰好一条`);
    assert.equal(count(en, k), 1, `en 里 ${k} 应恰好一条`);
  }
  assert.equal(entry(zh, 'side.renamed'), '已重命名为「{t}」');
  assert.equal(entry(zh, 'side.renameFailed'), '重命名失败:{e}');
  assert.equal(entry(en, 'side.renamed'), 'Renamed to "{t}"');
  assert.equal(entry(en, 'side.renameFailed'), 'Rename failed: {e}');
});

// ---------------- doRename 真跑 ----------------

test('LOC-F3s 重命名: 空名(只有空白)→ 不发请求、不提示, 重命名框关掉', async () => {
  const { self, rec } = makeHost({ locale: 'zh', current: '旧名' });
  self.renameText = '   ';
  self.doRename('s1');
  await settle();
  assert.equal(self.renameForId, '');
  assert.deepEqual(rec.posts, []);
  assert.deepEqual(rec.toasts, []);
  assert.equal(rec.refreshed, 0);
});

test('LOC-F3s 重命名: 与现名相同(两头多出空白也算相同)→ 不发请求、不提示', async () => {
  const { self, rec } = makeHost({ locale: 'zh', current: '旧名' });
  self.renameText = '  旧名  ';
  self.doRename('s1');
  await settle();
  assert.equal(self.renameForId, '');
  assert.deepEqual(rec.posts, []);
  assert.deepEqual(rec.toasts, []);
});

test('LOC-F3s 重命名成功: 发出去的是新名字, 提示「已重命名为「新名」」success 2.5 秒, 刷新一次', async () => {
  const { self, rec } = makeHost({ locale: 'zh', current: '旧名' });
  self.renameText = '  新名  ';
  self.doRename('s1');
  await settle();
  assert.equal(self.renameForId, '');
  assert.deepEqual(rec.posts, [['s1', '新名']]);
  assert.deepEqual(rec.toasts, [{ text: '已重命名为「新名」', kind: 'success', durationMs: 2500 }]);
  assert.equal(rec.refreshed, 1);
});

test('LOC-F3s 重命名失败: 提示「重命名失败:<原因>」error 2.5 秒, 不刷新', async () => {
  const { self, rec } = makeHost({ locale: 'zh', current: '旧名', reply: 'session not found' });
  self.renameText = '新名';
  self.doRename('s1');
  await settle();
  assert.deepEqual(rec.posts, [['s1', '新名']]);
  assert.deepEqual(rec.toasts, [{ text: '重命名失败:session not found', kind: 'error', durationMs: 2500 }]);
  assert.equal(rec.refreshed, 0);
});

test('LOC-F3s 重命名: 名字取前 120 个字符(Windows commitRename 的 slice(0, 120))', async () => {
  const { self, rec } = makeHost({ locale: 'zh', current: '' });
  self.renameText = 'x'.repeat(130);
  self.doRename('s1');
  await settle();
  assert.equal(rec.posts[0][1].length, 120);
  assert.equal(rec.toasts[0].text, `已重命名为「${'x'.repeat(120)}」`);
});

test('LOC-F3s 重命名: 会话 id 原样交给改名请求, 名字中间的空白留着(URL 编码在 AppStore 里, 见 locf3v-rename-defer.test.ts)', async () => {
  const { self, rec } = makeHost({ locale: 'zh', current: '' });
  self.renameText = '  名 字\t';
  self.doRename('a b/c');
  await settle();
  assert.deepEqual(rec.posts, [['a b/c', '名 字']]);
});

test('LOC-F3s 重命名(英文界面): Renamed to "New" / Rename failed: boom', async () => {
  const ok = makeHost({ locale: 'en', current: 'Old' });
  ok.self.renameText = 'New';
  ok.self.doRename('s1');
  await settle();
  assert.deepEqual(ok.rec.toasts, [{ text: 'Renamed to "New"', kind: 'success', durationMs: 2500 }]);
  const bad = makeHost({ locale: 'en', current: 'Old', reply: 'boom' });
  bad.self.renameText = 'New';
  bad.self.doRename('s1');
  await settle();
  assert.deepEqual(bad.rec.toasts, [{ text: 'Rename failed: boom', kind: 'error', durationMs: 2500 }]);
});

test('LOC-F3s 侧栏的辅助方法: 不给时长 = 4 秒(Windows 的默认值)', () => {
  const { self, rec } = makeHost({ locale: 'zh', current: '' });
  self.showToast('一条', 'error');
  self.showToast('两条', 'warning', 8000);
  self.showToast('三条');
  assert.deepEqual(rec.toasts, [
    { text: '一条', kind: 'error', durationMs: 4000 },
    { text: '两条', kind: 'warning', durationMs: 8000 },
    { text: '三条', kind: 'info', durationMs: 4000 },
  ]);
});
