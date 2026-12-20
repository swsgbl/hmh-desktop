// LOC-F3w3:侧栏搜索框「点到别处就失焦」(基准 = Windows components/Sidebar.tsx:搜索框是一个普通的 input, 点到它外面 —— 空白处、会话行、清除钮 —— 浏览器就让它失焦)。
//   深开鸿改前(取证机实测, 2026-12-19 15:41, 包 40560378…):点搜索框、打 9153, 再触摸别处 —— 搜索框还有焦点环与光标,
//   再按数字 3 还是进了搜索框。与 LOC-F3w2 的行内重命名框是同一个毛病(这个平台上触摸别处 TextInput 不失焦)。
// 改后:pages/Sidebar.ets 走 LOC-F3w2 留下的那条路 —— 搜索框自己记下落在它里面的那一次按下(searchPressTouch / searchPressMouse),
//   根每上报一次按下(model/RootDown.ets 的 rootDownRev)就推迟一步对坐标(onSearchRootDown):搜索框拿着焦点、按下不在框里 →
//   让输入框退出编辑态(控制器自己的 stopEditing = 失焦, 之后的按键归根容器;2026-12-19 取证机上量到按下之后 23 毫秒失焦回调到来);
//   在框里 → 不动。对坐标用 model/RootDown.ets 的 pressInside(经原样拷贝 tests/root-down-ets.ts 真的调用)。
//   不用 focusControl.requestFocus('root'):在这台系统上它只返回 true、输入框不会失焦(2026-12-19 三个探针包, 0 / 60 / 400 毫秒三个时刻都量过);
//   不用 componentUtils.getRectangleById 量框:SDK 已标弃用, 编译多一条警告。
//   一并修 Ctrl+F 的全选:框没拿着焦点时 requestFocus 之后紧跟的全选不生效(LOC-F3w2 量到的), 改成拿到焦点那一刻再全选
//   (searchFocusAndSelect / searchOnFocus)。改前搜索框带着字失焦的情形几乎没有(Esc 先清字), 点别处就失焦之后常走 ——
//   不修的话 Ctrl+F 再打字是接在后面而不是替换(Windows: focus + select())。
// 做法:Sidebar 的六个方法原文取出来、转译后在假对象上真跑;再钉住写法。宿主机跑。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import * as down from './root-down-ets.ts';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (p: string): string => readFileSync(p).toString('utf8').replace(/\r\n/g, '\n');
const side = lf(join(etsDir, 'pages', 'Sidebar.ets'));
const index = lf(join(etsDir, 'pages', 'Index.ets'));
const TS = { compilerOptions: { target: ts.ScriptTarget.ES2020 } };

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
const methodIn = (src: string, file: string, name: string): string => braces(src, `\n  private ${name}(`, file).slice(1);
const times = (src: string, part: string): number => src.split(part).length - 1;

// ---- 假的 AppStorage(model/RootDown.ets 往里写;Sidebar 的方法从里面读) ----
const store = new Map<string, number>();
(globalThis as any).AppStorage = {
  setOrCreate: (k: string, v: number): void => { store.set(k, v); },
  get: (k: string): number | undefined => store.get(k),
};

// ================= 六个方法在假对象上真跑 =================
type Timer = { run: () => void; pending: () => number };
type Host = { self: any; timer: Timer; stopped: number; focus: string[]; focusOk: boolean; sel: Array<[number, number]> };
const NAMES = ['searchPressTouch', 'searchPressMouse', 'onSearchRootDown', 'searchFocusAndSelect', 'searchOnFocus', 'searchSelectAll'];
const sjs = ts.transpileModule(`class T {\n${NAMES.map((n) => methodIn(side, 'Sidebar.ets', n)).join('\n')}\n}`, TS).outputText;
/** 假的侧栏:六个方法挂在原型的假对象上;定时器攒着由测试放行;退出编辑态、全选、焦点请求都记下来;pressInside 用的是真的(来自原样拷贝) */
const build = (focused: boolean, rootX: number, rootY: number): Host => {
  const timers: Array<() => void> = [];
  const focus: string[] = [];
  const sel: Array<[number, number]> = [];
  const host: Host = { self: null, timer: { run: (): void => { while (timers.length > 0) timers.shift()!(); }, pending: (): number => timers.length }, stopped: 0, focus, focusOk: true, sel };
  const T = new Function('setTimeout', 'TouchType', 'MouseButton', 'MouseAction', 'AppStorage', 'ROOT_DOWN_X', 'ROOT_DOWN_Y', 'pressInside', 'focusControl', `${sjs}\nreturn T;`)(
    (fn: () => void): number => { timers.push(fn); return timers.length; },
    { Down: 'Down', Up: 'Up', Move: 'Move', Cancel: 'Cancel' },
    { Left: 'Left', Right: 'Right' },
    { Press: 'Press', Release: 'Release' },
    (globalThis as any).AppStorage, 'rootDownX', 'rootDownY', down.pressInside,
    { requestFocus: (id: string): boolean => { focus.push(id); return host.focusOk; } },
  );
  const self = new T();
  self.searchFocus = focused;
  self.searchPressX = -1;
  self.searchPressY = -1;
  self.searchSelectOnFocus = false;
  self.search = '';
  self.searchCtl = {
    stopEditing: (): void => { host.stopped += 1; },
    setTextSelection: (a: number, b: number): void => { sel.push([a, b]); },
  };
  host.self = self;
  store.set('rootDownX', rootX);
  store.set('rootDownY', rootY);
  return host;
};
const touch = (type: string, x: number, y: number): any => ({ type, touches: type === 'Cancel' ? [] : [{ windowX: x, windowY: y, x: x - 770, y: y - 339 }] });
const mouse = (button: string, action: string, x: number, y: number): any => ({ button, action, windowX: x, windowY: y });

// ================= ① 点到别处就失焦 =================
test('LOC-F3w3 记按下: 触摸 Down 记窗口坐标;Up / Move / Cancel 不动;没有触点不动', (): void => {
  const h = build(false, -1, -1);
  h.self.searchPressTouch(touch('Down', 800, 445));
  assert.equal(h.self.searchPressX, 800);
  assert.equal(h.self.searchPressY, 445, '记的是窗口坐标, 不是相对自己的');
  h.self.searchPressTouch(touch('Up', 900, 640));
  assert.equal(h.self.searchPressX, 800, 'Up 不记');
  h.self.searchPressTouch(touch('Move', 901, 641));
  assert.equal(h.self.searchPressY, 445, 'Move 不记');
  h.self.searchPressTouch({ type: 'Down', touches: [] });
  assert.equal(h.self.searchPressX, 800, 'Down 但没有触点: 不动, 也不抛');
});

test('LOC-F3w3 记按下: 鼠标左键按下记;别的键、松开不记', (): void => {
  const h = build(false, -1, -1);
  h.self.searchPressMouse(mouse('Right', 'Press', 800, 445));
  assert.equal(h.self.searchPressX, -1, '右键不记');
  h.self.searchPressMouse(mouse('Left', 'Release', 800, 445));
  assert.equal(h.self.searchPressX, -1, '松开不记');
  h.self.searchPressMouse(mouse('Left', 'Press', 800, 445));
  assert.equal(h.self.searchPressX, 800);
  assert.equal(h.self.searchPressY, 445);
});

test('LOC-F3w3 搜索框拿着焦点、根上报的按下与框里记下的那一次对得上 → 不动', (): void => {
  const h = build(true, 800, 445);
  h.self.searchPressTouch(touch('Down', 800, 445));
  h.self.onSearchRootDown();
  h.timer.run();
  assert.equal(h.stopped, 0);
  const h2 = build(true, 803, 448);
  h2.self.searchPressTouch(touch('Down', 800, 445));
  h2.self.onSearchRootDown();
  h2.timer.run();
  assert.equal(h2.stopped, 0, '横竖各差 3px 也算同一次');
});

test('LOC-F3w3 搜索框拿着焦点、按下落在框外(检查器空白处 1700,790)→ 推迟一步之后让输入框退出编辑态;不请求别的节点拿焦点', (): void => {
  const h = build(true, 1700, 790);
  h.self.searchPressTouch(touch('Down', 883, 449));   // 上一次是点进了搜索框
  h.self.onSearchRootDown();
  assert.equal(h.stopped, 0, '这一轮事件之内先不动');
  assert.equal(h.timer.pending(), 1, '攒了一个推迟的检查');
  h.timer.run();
  assert.equal(h.stopped, 1, '退出编辑态(= 失焦)一次');
  assert.deepEqual(h.focus, [], '不靠 focusControl.requestFocus —— 它在这台系统上不会让输入框失焦');
});

test('LOC-F3w3 搜索框拿着焦点但从没有按下落在它里面(键盘 Ctrl+F 聚焦的)→ 根一上报就让它退出编辑态', (): void => {
  const h = build(true, 1700, 790);
  h.self.onSearchRootDown();
  h.timer.run();
  assert.equal(h.stopped, 1);
});

test('LOC-F3w3 推迟的那一步里, 落在框里的按下才被记下(根比搜索框先收到)→ 也算在框里, 不动', (): void => {
  const h = build(true, 800, 445);
  h.self.onSearchRootDown();                            // 这时 searchPressX 还是 -1
  h.self.searchPressTouch(touch('Down', 800, 445));     // 搜索框后收到
  h.timer.run();
  assert.equal(h.stopped, 0);
});

test('LOC-F3w3 搜索框没拿着焦点 → 根上报再多次也不排检查、不退出编辑态', (): void => {
  const h = build(false, 1700, 790);
  h.self.onSearchRootDown();
  assert.equal(h.timer.pending(), 0);
  h.timer.run();
  assert.equal(h.stopped, 0);
});

test('LOC-F3w3 推迟的那一步里焦点已经没了(鼠标点别处自己失焦了)→ 不再动', (): void => {
  const h = build(true, 1700, 790);
  h.self.onSearchRootDown();
  h.self.searchFocus = false;   // onBlur 已经来过
  h.timer.run();
  assert.equal(h.stopped, 0);
});

test('LOC-F3w3 退的是搜索框自己那个控制器, 只退一次', (): void => {
  const h = build(true, 1700, 790);
  h.self.onSearchRootDown();
  h.timer.run();
  assert.equal(h.stopped, 1);
  h.self.searchFocus = false;   // 失焦回调来过之后, 根再上报
  h.self.onSearchRootDown();
  h.timer.run();
  assert.equal(h.stopped, 1, '已经不在编辑态了, 不再退');
});

// ================= ② Ctrl+F 聚焦并全选 =================
test('LOC-F3w3 Ctrl+F 时搜索框已经拿着焦点 → 立刻全选, 不再请求焦点', (): void => {
  const h = build(true, -1, -1);
  h.self.search = '9153';
  h.self.searchFocusAndSelect();
  assert.deepEqual(h.sel, [[0, 4]]);
  assert.deepEqual(h.focus, [], '再 requestFocus 不会触发 onFocus, 没有必要');
  assert.equal(h.self.searchSelectOnFocus, false);
});

test('LOC-F3w3 Ctrl+F 时搜索框没拿着焦点(刚点到别处失焦了)→ 先请求焦点, 拿到焦点那一刻才全选', (): void => {
  const h = build(false, -1, -1);
  h.self.search = '915';
  h.self.searchFocusAndSelect();
  assert.deepEqual(h.focus, ['sb-search']);
  assert.deepEqual(h.sel, [], '焦点还没到: 这时候全选不生效, 所以先不做');
  assert.equal(h.self.searchSelectOnFocus, true, '记下了');
  h.self.searchFocus = true;   // onFocus 来了
  h.self.searchOnFocus();
  assert.deepEqual(h.sel, [[0, 3]]);
  assert.equal(h.self.searchSelectOnFocus, false, '记下的那笔用掉了');
});

test('LOC-F3w3 拿到焦点那一刻的全选只做一次;点进搜索框拿到的焦点(没记账)不全选', (): void => {
  const h = build(false, -1, -1);
  h.self.search = '91';
  h.self.searchOnFocus();
  assert.deepEqual(h.sel, [], '没记账: 手指点进来的, 光标照常停在点的地方');
  h.self.searchFocusAndSelect();
  h.self.searchFocus = true;
  h.self.searchOnFocus();
  h.self.searchOnFocus();       // onFocus 不会来两次, 万一来也不重复全选
  assert.deepEqual(h.sel, [[0, 2]]);
});

test('LOC-F3w3 框里没有字时 Ctrl+F 只聚焦, 不全选', (): void => {
  const h = build(true, -1, -1);
  h.self.searchFocusAndSelect();
  assert.deepEqual(h.sel, []);
  const h2 = build(false, -1, -1);
  h2.self.searchFocusAndSelect();
  h2.self.searchFocus = true;
  h2.self.searchOnFocus();
  assert.deepEqual(h2.sel, []);
});

test('LOC-F3w3 节点没挂上(侧栏是收起的抽屉, requestFocus 回 false)→ 记下的那笔撤掉, 以后点进搜索框不会莫名其妙全选', (): void => {
  const h = build(false, -1, -1);
  h.self.search = '91';
  h.focusOk = false;
  h.self.searchFocusAndSelect();
  assert.equal(h.self.searchSelectOnFocus, false);
  h.self.searchFocus = true;
  h.self.searchOnFocus();
  assert.deepEqual(h.sel, []);
});

// ================= 源码钉 =================
test('LOC-F3w3 源码钉: 侧栏监听 rootDownRev、引入 pressInside;搜索框上挂着记按下的两个回调;失焦走控制器自己的 stopEditing, 不靠 requestFocus;拿到焦点那一刻补全选;根节点照旧上报按下', (): void => {
  assert.equal(times(side, "@StorageProp('rootDownRev') @Watch('onSearchRootDown') rootDownRev: number = 0"), 1, '监听恰好一处');
  assert.equal(times(side, "import { ROOT_DOWN_X, ROOT_DOWN_Y, pressInside } from '../model/RootDown'"), 1);
  assert.equal(times(side, '.onTouch((e: TouchEvent): void => { this.searchPressTouch(e) })'), 1, '触摸按下挂在搜索框上');
  assert.equal(times(side, '.onMouse((e: MouseEvent): void => { this.searchPressMouse(e) })'), 1, '鼠标按下挂在搜索框上');
  assert.equal(times(side, "TextInput({ placeholder: this.L('side.search'), text: this.search, controller: this.searchCtl })"), 1, '搜索框用的就是 searchCtl 这个控制器');
  assert.equal(times(side, ".id('sb-search')"), 1, '搜索框的 id');
  const chain = side.slice(side.indexOf(".id('sb-search')"), side.indexOf(".onKeyEvent", side.indexOf(".id('sb-search')")));
  assert.equal(times(chain, '.onFocus('), 1, '搜索框上只有一个 onFocus(再挂一个会把前一个盖掉)');
  assert.equal(times(chain, "this.searchFocus = true; AppStorage.setOrCreate('sbSearchFocused', true); this.searchOnFocus() }"), 1, '获焦时置真, 并补做记下的全选');
  assert.equal(times(chain, ".onBlur(() => { this.searchFocus = false; AppStorage.setOrCreate('sbSearchFocused', false) })"), 1, '失焦时置假');
  assert.ok(chain.indexOf(".onTouch((e: TouchEvent): void => { this.searchPressTouch(e) })") > chain.indexOf(".onBlur("), '两个回调挂在搜索框自己的属性链上(失焦回调之后、按键回调之前)');
  assert.equal(times(side, 'private searchPressX: number = -1'), 1);
  assert.equal(times(side, 'private searchPressY: number = -1'), 1);
  assert.equal(times(side, 'private searchSelectOnFocus: boolean = false'), 1);
  const m = methodIn(side, 'Sidebar.ets', 'onSearchRootDown');
  assert.equal(times(m, 'this.searchCtl.stopEditing()'), 1, '框外 → 让输入框退出编辑态, 恰好一处');
  assert.equal(times(m, 'requestFocus'), 0, '不用 focusControl.requestFocus(\'root\'):在这台系统上它不会让输入框失焦(2026-12-19 三个探针包量过)');
  assert.ok(m.includes('ROOT_DOWN_X') && m.includes('ROOT_DOWN_Y') && m.includes('pressInside('), '坐标取根上报的那两个键, 对坐标用 pressInside');
  assert.equal(times(m, 'getRectangleById'), 0, '不用已弃用的 componentUtils.getRectangleById');
  assert.equal(times(side, 'onSearchRootDown'), 2, '方法名只出现在声明与 @Watch 里');
  assert.equal(times(side, 'setTimeout(() => { this.searchFocusAndSelect() }, 0)'), 1, 'Ctrl+F 走 searchFocusAndSelect');
  assert.equal(times(side, "focusControl.requestFocus('sb-search')"), 1, '请求搜索框焦点只在 searchFocusAndSelect 里');
  const f = methodIn(side, 'Sidebar.ets', 'searchFocusAndSelect');
  assert.equal(times(f, 'this.searchSelectAll()'), 1, '已经拿着焦点: 立刻全选');
  assert.ok(f.includes('this.searchSelectOnFocus = true') && f.includes("if (!focusControl.requestFocus('sb-search')) { this.searchSelectOnFocus = false }"), '没拿着焦点: 记一笔再请求;请求不成把那一笔撤掉');
  const o = methodIn(side, 'Sidebar.ets', 'searchOnFocus');
  assert.ok(o.includes('if (!this.searchSelectOnFocus) { return }') && o.includes('this.searchSelectOnFocus = false') && o.includes('this.searchSelectAll()'), '拿到焦点: 记过才全选, 用掉那笔记');
  assert.ok(methodIn(index, 'Index.ets', 'rootTouch').includes('noteRootDown(e.touches[0].windowX, e.touches[0].windowY)'), '根节点照旧上报触摸按下');
  assert.ok(methodIn(index, 'Index.ets', 'rootMouse').includes('noteRootDown(e.windowX, e.windowY)'), '根节点照旧上报鼠标左键按下');
});
