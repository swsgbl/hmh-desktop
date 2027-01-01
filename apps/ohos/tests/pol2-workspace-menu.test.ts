// POL2(2027-01-01, 监督者在 VMware 那台上验 POL1b 镜像时发现的两个问题, 深开鸿这边):
//   (1) 工作区菜单里路径一长, 名字被挤成「l…」「c…」: 名字至少留菜单宽的 36%(Menu.tailMax 给次要说明封顶), 路径太长时留结尾
//       (DockFiles.tailOfPath)—— 一列工作区的路径开头都一样, 省略号砍结尾就分不出来。
//   (2) 在「添加工作区(绝对路径)…」里填路径回车: 输入框清空、界面没有任何变化。现在: 成功提示 + 切到新加的这个
//       (应答里带着新列表, 按路径认出它; 与「浏览…」选目录那条路一样)。
//   struct 宿主机跑不了: 纯函数 / 方法体取出来转译后在假对象上真跑(做法同 tests/locf3q-settings-width.test.ts), 其余读源码断言。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const menu = lf(join(etsDir, 'components', 'Menu.ets'));
const dock = lf(join(etsDir, 'model', 'DockFiles.ets'));
const pane = lf(join(etsDir, 'components', 'FilesPane.ets'));
const i18n = lf(join(etsDir, 'model', 'I18n.ets'));
const count = (s: string, needle: string): number => s.split(needle).length - 1;
const compile = (src: string): string => ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText;   // module 写明: 片段里有 export

function skipString(src: string, i: number, quote: string): number {
  let j = i + 1;
  for (; j < src.length; j++) {
    if (src[j] === '\\') j++;
    else if (src[j] === quote) return j;
  }
  return src.length - 1;
}
/** 取出 struct 里的一个方法(行首的 `  <sig>` 到配平的 `}`; 字符串与注释里的花括号不算) */
function method(src: string, sig: string, file: string): string {
  const at = src.indexOf(`\n  ${sig}`);
  assert.ok(at >= 0, `${file} 缺 ${sig}`);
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
  throw new Error(`${file} 的 ${sig} 没有配平`);
}
const values = (key: string): string[] => [...i18n.matchAll(new RegExp(`'${key.replace(/\./g, '\\.')}'(?: \\|\\| '[^']*')?: '([^']*)'`, 'g'))].map((m) => m[1]);

const whereSrc = dock.match(/export function whereOfPath\([\s\S]*?\n\}\n/);
const whereOfPath = whereSrc === null ? null : (new Function('exports', `${compile(whereSrc[0])}\nreturn whereOfPath;`)({}) as (p: string, max?: number) => string);

test('whereOfPath: 放得下显示整个路径; 放不下只显示所在位置(上级路径)的结尾, 不超过 13 个字符', () => {
  assert.ok(whereOfPath !== null, 'DockFiles.ets 里有 whereOfPath');
  const f = whereOfPath as (p: string, max?: number) => string;
  assert.equal(f('C:/demo'), 'C:/demo', '短路径: 原样(Windows 基准截图里就是 C:/demo)');
  assert.equal(f('/workspace'), '/workspace', '13 个字符以内: 原样');
  assert.equal(f('/'), '/', '根目录');
  // 示例路径里的目录名都是编的; 期望值里也别写出「home 斜杠 名字」这种样子 —— 凭据门禁会把它当成账户目录名(2027-01-01 第一次提交时被它拦下)
  assert.equal(f('/data/local/home/demo-ws'), '…/local/home', '上级路径放得下: 省略号 + 整个上级路径');
  assert.equal(f('/data/service/el2/100/hmdfs/account/files/Docs/Documents/demo-picked'), '…/Documents', '上级路径也放不下: 在分隔符处断开(不从目录名中间断)');
  assert.equal(f('/srv/projects/build/hmh-desktop'), '…/build', '上级路径的结尾');
  assert.equal(f('/averyveryverylongname/child'), '…verylongname', '一级目录就超过上限: 才按字符硬截');
  for (const p of ['/data/local/home/demo-ws', '/data/service/el2/100/hmdfs/account/files/Docs/Documents/other-picked', '/srv/projects/build/hmh-desktop', '/averyveryverylongname/child', '/a/bc/de']) {
    assert.ok(f(p).length <= 13, `${p}: 不超过 13 个字符(这一栏最宽 88px)`);
  }
  assert.equal(f('/a/bc/de', 5), '…/bc', '上限也可以指定');
});

test('Menu.tailMax: 次要说明最宽 = min(58% 菜单宽, 行宽 − 固定部分 − 名字的 36%)', () => {
  assert.ok(menu.includes('const MENU_LABEL_MIN_SHARE: number = 0.36'), '名字至少 36%');
  type Item = { shortcut: string; removeAria: string; label: string; meta: string; icon: string; checked: boolean; children: unknown[] };
  type Host = { menuW: number; items: Item[]; check: boolean; icon: boolean; anyCheck: () => boolean; anyIcon: () => boolean; hasSub: (m: Item) => boolean; tailMax: (m: Item) => number; widthNow: () => number };
  // POL3 起行尾还可以带「移除」叉: 带叉的菜单随内容加宽(menuWidthFor)、带叉的行名字按实测宽度留 —— 三个模块级函数
  //   (量宽 / 一行的固定部分 / 菜单宽度)与 struct 里的三个方法一起转译
  const src = (name: string): string => { const m = menu.match(new RegExp(`(export )?function ${name}\\([\\s\\S]*?\\n\\}\\n`)); assert.ok(m !== null, `Menu.ets 里有 ${name}`); return m === null ? '' : m[0]; };
  const js = compile(`${src('menuTextW')}\n${src('menuRowFixed')}\n${src('menuWidthFor')}\nclass T {\n${method(menu, 'private rowFixed(m: MenuItem): number {', 'Menu.ets')}\n${method(menu, 'private widthNow(): number {', 'Menu.ets')}\n${method(menu, 'private tailMax(m: MenuItem): number {', 'Menu.ets')}\n}`);
  // 测量工具与字号在这里是假的: 每个字符 7px
  const MeasureText = { measureText: (o: { textContent: string }): number => o.textContent.length * 7 };
  const exported: Record<string, (items: unknown[], m?: unknown, base?: number) => number> = {};
  const T = new Function('exports', 'MENU_LABEL_MIN_SHARE', 'MENU_SHORTCUT_W', 'MENU_REMOVE_W', 'MeasureText', 'Metrics', `${js}\nreturn T;`)(exported, 0.36, 62, 16, MeasureText, { fontBody: 13, fontCallout: 12 }) as new () => Host;
  const self = (menuW: number, check: boolean, icon: boolean, item: Partial<Item>): Host => {
    const s = new T();
    s.menuW = menuW;
    s.check = check;
    s.icon = icon;
    s.anyCheck = () => check;
    s.anyIcon = () => icon;
    s.hasSub = () => false;
    // 勾位 / 图标位按整张菜单里有没有定(menuRowFixed 扫全表): 要的那一种放在前头的标记项上; 量的那一项在第二位
    s.items = [{ shortcut: '', removeAria: '', label: '', meta: '', icon: icon ? 'folder' : '', checked: check, children: [] }, { shortcut: '', removeAria: '', label: '', meta: '', icon: '', checked: false, children: [], ...item }];
    return s;
  };
  const at = (menuW: number, check: boolean, icon: boolean, shortcut = ''): number => {
    const s = self(menuW, check, icon, { shortcut });
    return s.tailMax(s.items[1]);
  };
  assert.equal(at(264, true, true), 88, '工作区菜单(勾位 + 图标位, 264 宽): 路径最宽 88, 名字留 95');
  assert.equal(at(264, false, false), 130, '没有勾位 / 图标位: 路径最宽 130(不到 58% 的上限 153)');
  assert.equal(at(264, false, false, 'Ctrl+N'), 68, '还有快捷键: 再让出 62');
  assert.equal(at(120, true, true), 24, '很窄的菜单: 至少给路径留 24');
  assert.equal(at(600, false, false), 345, '600 宽: 名字的 36%(216)留给路径 345, 还没到 58% 的上限');
  assert.equal(at(1000, false, false), 580, '很宽的菜单: 封在 58%');
  assert.ok(menu.includes('.constraintSize({ maxWidth: this.tailMax(m) })'), '次要说明的最大宽度走 tailMax');
  assert.equal(menu.includes('.constraintSize({ maxWidth: this.menuW * 0.58 })'), false, '不再直接写 58%');
  // POL3: 带叉的工作区菜单随内容加宽(Windows 的 .menu 只有 min-width 200, 是内容撑开的); 行里名字优先
  //   (2027-01-01 真机: 按固定份额算, 264 宽里「loc3-picked2」「hmh-desktop」全被挤成「loc3-…」「hmh-…」)
  const ws = (label: string, meta: string): { w: number; tail: number } => {
    const s = self(264, true, true, { removeAria: 'x', label, meta });
    return { w: s.widthNow(), tail: s.tailMax(s.items[1]) };
  };
  // 量宽 = 字符数 × 7 × 1.15: 「loc3-picked2」97、「…/Documents」89 → 104 + 97 + 8 + 89 = 298
  assert.deepEqual(ws('loc3-picked2', '…/Documents'), { w: 298, tail: 89 }, '菜单加宽到 298: 名字 105、所在位置整条放下');
  assert.deepEqual(ws('ab', ''), { w: 264, tail: 136 }, '内容窄: 还是 264, 所在位置拿剩下的 136');
  assert.deepEqual(ws('x'.repeat(30), '…/Documents'), { w: 380, tail: 86 }, '名字很长: 菜单封顶 380, 名字封顶一半(190), 所在位置 86');
  assert.equal(self(264, true, true, { shortcut: '' }).widthNow(), 264, '没有叉的菜单不加宽');
  assert.ok(menu.includes('.width(this.widthNow())'), '菜单容器按 widthNow 定宽');
  assert.equal(menu.includes('.width(this.menuW)'), false, '不再直接用宿主给的宽度');
});

test('FilesPane: 菜单里的路径经 tailOfPath; 添加成功 → 成功提示 + 切到新加的这个', () => {
  assert.ok(pane.includes("previewHead, wsCurrentName, wsSwitched, whereOfPath } from '../model/DockFiles'"), '引入 whereOfPath');
  assert.ok(pane.includes('m.meta = whereOfPath(src[i].path)'), '菜单项的路径: 放得下全显示, 放不下只显示所在位置的结尾');
  assert.equal(pane.includes('tailOfPath'), false, '按 28 个字符截的那个旧规则不留着(真机上仍被省略号再砍一刀)');
  const b = method(pane, 'private async addWs(): Promise<void> {', 'FilesPane.ets');
  const okAt = b.indexOf("if (o['ok'] === true) {");
  const ok = b.slice(okAt);
  assert.ok(ok.includes("toast(this.L('dock.addWsDone').replace('{n}', wsNameOf(p)), 'success')"), '成功提示');
  assert.ok(ok.includes("AppStorage.setOrCreate('wsUseReq', hit)"), '切到新加的(与菜单选中同一个信号)');
  assert.ok(ok.includes("if (hit !== '' && hit !== this.wsCurrent) {"), '认不出 / 已是当前的不切');
  assert.ok(ok.includes('const want: string = p.replace(/[\\\\/]+$/, \'\').toLowerCase()'), '按路径认(不分大小写)');
  assert.ok(ok.indexOf('await this.refreshWs()') < ok.indexOf("toast(this.L('dock.addWsDone')"), '先刷新列表再提示');
  assert.equal(count(b, 'toast('), 2, '成功提示 + 原有的失败提示');
});

test('文件页签从当前工作区的根目录开始(此前空路径列的是文件系统根「/」, 用户得自己点进工作区; 2027-01-01 真机)', () => {
  const e = method(pane, 'ensureLoaded(): void {', 'FilesPane.ets');
  assert.equal(count(e, 'this.loadFs(this.wsRootPath())'), 2, '两处(工作区列表已在 / 还没拉)都从工作区根开始');
  assert.ok(e.includes('this.refreshWs().then((): void => {'), '列表还没拉过: 拉完再从工作区根开始(根目录要知道当前工作区的路径)');
  assert.equal(count(pane, "loadFs('')"), 0, 'FilesPane 里不再有「空路径 = 文件系统根」的调用');
  type Host = { wsRootPath: () => string };
  const js = compile(`class T {\n${method(pane, 'private wsRootPath(): string {', 'FilesPane.ets')}\n}`);
  const bag: Record<string, unknown> = {};
  const AppStorage = { get: (k: string): unknown => bag[k] };
  const T = new Function('AppStorage', `${js}\nreturn T;`)(AppStorage) as new () => Host;
  const items = [{ id: 'ws-a', name: 'scripts', path: '/data/local/home/build/hmh-desktop/scripts' }, { id: 'ws-b', name: 'hmh-desktop', path: '/data/local/home/build/hmh-desktop' }];
  bag['wsItems'] = items;
  bag['wsCurrent'] = 'ws-a';
  assert.equal(new T().wsRootPath(), '/data/local/home/build/hmh-desktop/scripts', '当前工作区的路径');
  bag['wsCurrent'] = 'ws-b';
  assert.equal(new T().wsRootPath(), '/data/local/home/build/hmh-desktop', '切到别的工作区后是它的');
  bag['wsCurrent'] = 'ws-zzz';
  assert.equal(new T().wsRootPath(), '', '当前工作区不在列表里 → 空(那时才列文件系统根)');
  bag['wsItems'] = undefined;
  assert.equal(new T().wsRootPath(), '', '列表还没有 → 空');
});

test('词条: 「已添加工作区」中英各一条', () => {
  assert.deepEqual(values('dock.addWsDone'), ['已添加工作区「{n}」', 'Workspace "{n}" added']);
});
