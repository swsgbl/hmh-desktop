// POL4(2027-01-01 晚,全面检查):深开鸿的菜单(AppMenu)是一个 Column —— 内容比可用高度高时直接被裁掉,底下的行点不到;
//   Windows 的 .menu 是 overflow-y: auto,超高了在菜单里滚。现在宿主把可用高度传进来(maxH),内容比它高时菜单主体装进 Scroll,
//   高度封在可用高度。先接的 = 会变长的几处:工具栏四个菜单(工作区 / 会话 / 模型 / ⋯)、侧栏工作区菜单、文件页的工作区弹出钮。
//   struct 宿主机跑不了:纯函数 / 方法体取出来转译后在假对象上真跑(做法同 tests/pol2-workspace-menu.test.ts),其余读源码断言。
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
const pane = lf(join(etsDir, 'components', 'FilesPane.ets'));
const index = lf(join(etsDir, 'pages', 'Index.ets'));
const compile = (src: string): string => ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText;
const count = (s: string, needle: string): number => s.split(needle).length - 1;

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
const exported = (src: string, name: string): string => { const m = src.match(new RegExp(`export function ${name}\\([\\s\\S]*?\\n\\}\\n`)); assert.ok(m !== null, `缺 ${name}`); return m === null ? '' : m[0]; };

test('AppMenu: 主体是单独的 builder;内容比可用高度高时装进 Scroll、高度封在可用高度;容器(宽度 / id / 按键)还在最外层 Stack 上', () => {
  assert.ok(menu.includes('@Builder\n  menuBody() {'), '菜单主体是 @Builder menuBody');
  assert.ok(menu.includes('@Prop maxH: number = 0'), '宿主给的可用高度(0 = 不限)');
  const b = menu.slice(menu.indexOf('\n  build() {'));
  const scrollAt = b.indexOf('if (this.needsScroll()) {');
  assert.ok(scrollAt >= 0, 'build 里按 needsScroll 分支');
  const branch = b.slice(scrollAt, b.indexOf('// ---- 子菜单'));
  assert.ok(branch.includes('Scroll() {') && branch.includes('this.menuBody()') && branch.includes('.height(this.maxH)') && branch.includes('.scrollable(ScrollDirection.Vertical)'), '装进 Scroll、高度封顶');
  assert.ok(branch.includes('} else {\n      this.menuBody()\n    }'), '不超高时照旧直接画主体(别的菜单的树不变)');
  assert.equal(count(b, 'this.menuBody()'), 2, '主体只在这两处被画');
  assert.ok(b.slice(b.lastIndexOf('.width(this.widthNow())')).includes('.id(this.focusId)'), '最外层 Stack 仍按 widthNow 定宽、以 focusId 为 id');
  // needsScroll 真跑:menuHeight 取自 Menu.ets(内边距 5 × 2、行高 22、标题行 21、分隔线 11)
  const exportedFns: Record<string, (items: unknown[]) => number> = {};
  const js = compile(`${exported(menu, 'menuHeight')}\nclass T {\n${method(menu, 'private needsScroll(): boolean {', 'Menu.ets')}\n}`);
  const T = new Function('exports', 'Metrics', `${js}\nreturn T;`)(exportedFns, { menuPad: 5, menuItemH: 22 }) as new () => { maxH: number; items: unknown[]; needsScroll: () => boolean };
  const menuHeight = exportedFns['menuHeight'];
  const self = new T();
  const ten = Array.from({ length: 10 }, (_v, i) => ({ separatorAbove: i === 0 }));
  self.items = ten;
  self.maxH = 0;
  assert.equal(self.needsScroll(), false, '宿主没给可用高度 → 不判(没接线的宿主保持原样)');
  self.maxH = menuHeight(ten);
  assert.equal(self.needsScroll(), false, '恰好装得下');
  self.maxH = menuHeight(ten) - 1;
  assert.equal(self.needsScroll(), true, '差一像素也要滚');
});

test('工具栏四个菜单与侧栏工作区菜单把可用高度传进去(根 Stack 高 − 菜单顶边 − 8)', () => {
  type Host = { winH: number; menuRoomH: (top: number) => number };
  const T = new Function('Metrics', `${compile(`class T {\n${method(index, 'private menuRoomH(top: number): number {', 'Index.ets')}\n}`)}\nreturn T;`)({ toolbarH: 37 }) as new () => Host;
  const self = new T();
  self.winH = 644;
  assert.equal(self.menuRoomH(35), 638, '内容区 644 + 工具栏 37 − 顶边 35 − 8');
  assert.equal(self.menuRoomH(46), 627, '模型菜单顶边 46');
  assert.equal(count(index, 'maxH: this.menuRoomH(Metrics.toolbarH - 2)'), 2, '工作区 ▾ 与 ⋯ 菜单');
  assert.equal(count(index, 'maxH: this.menuRoomH(42)'), 1, '会话菜单');
  assert.equal(count(index, 'maxH: this.menuRoomH(46)'), 1, '模型菜单');
  assert.ok(index.includes("signalKey: 'wsSideReq', menuW: 264, maxH: this.sideWsPlace.maxH,"), '侧栏工作区菜单:可用高度来自定位结果');
});

test('文件页的工作区弹出钮:可用高度 = 与定位同一次 placeMenuBelow 的 maxH', () => {
  assert.ok(pane.includes('menuW: 264, maxH: this.wsMenuMaxH(), focusId: \'mk-files-ws\''), '传给 AppMenu');
  const m = method(pane, 'private wsMenuMaxH(): number {', 'FilesPane.ets');
  assert.ok(m.includes('return placeMenuBelow(this.wsBtnL, this.wsBtnT, this.wsBtnB, menuWidthFor(items, 264), menuHeight(items), vpW, vpH).maxH'), '同一次定位的 maxH');
  assert.ok(m.includes('if (this.wsBtnB <= 0) {\n      return 0\n    }'), '按钮还没量到时不限');
});
