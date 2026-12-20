// LOC-F3w2:行内重命名框还差的两点(基准 = Windows components/Sidebar.tsx 的 RenameInput:挂载时 focus + select;点到别处 → input 失焦 → onBlur 提交)。
//   深开鸿改前(取证机实测, 2026-12-18 / 19, 包 af3c9ab 与三个探针包):① 打开即全选没生效 —— 紧跟 requestFocus 调 setTextSelection 保不住, 光标在末尾
//   (全选时机六个变体里只有这一个不成; 挪到 onFocus 里就成);② 触摸点到别处(消息流空白处、别的会话行)TextInput 不失焦、框还在;
//   鼠标点别处会失焦(不用管); 触摸落在重命名框里时那一行先于根收到(同一个时间戳)。
// 改后:① 全选在 TextInput 的 onFocus 里做, 只在打开后第一次获焦时(components/SessionRowItem.ets 的 renameFocused);
//      ② 首页根节点(.id('root'), 工具栏与内容区都在它下面)把每一次按下(触摸 Down / 鼠标左键按下)的窗口坐标与序号发到 AppStorage
//         (model/RootDown.ets 的 noteRootDown; 工具栏的按钮区自己拦下触摸, 由 components/Toolbar.ets 的 btnTouch 先报再拦);
//         重命名那一行记下落在自己框里的按下(renameRowTouch / renameRowMouse), 根上报了一次按下 → 推迟到这一轮事件之后对坐标,
//         不在框里 → blurCommit()(失焦提交那一条, 只提交一次的闸照旧管用)。
// 做法:三个文件里的方法原文取出来、转译后在假对象上真跑;model/RootDown.ets 经它的原样拷贝 tests/root-down-ets.ts 真的调用(AppStorage 给假的);再钉住写法。宿主机跑。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import * as down from './root-down-ets.ts';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const raw = (p: string): Buffer => readFileSync(p);
const lf = (p: string): string => raw(p).toString('utf8').replace(/\r\n/g, '\n');
const item = lf(join(etsDir, 'components', 'SessionRowItem.ets'));
const index = lf(join(etsDir, 'pages', 'Index.ets'));
const toolbar = lf(join(etsDir, 'components', 'Toolbar.ets'));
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

// ---- 假的 AppStorage(model/RootDown.ets 的 noteRootDown 往里写) ----
const store = new Map<string, number>();
(globalThis as any).AppStorage = {
  setOrCreate: (k: string, v: number): void => { store.set(k, v); },
  get: (k: string): number | undefined => store.get(k),
};

// ---- 行内重命名框(components/SessionRowItem.ets) ----
const RNAMES = ['fireRename', 'fireCancelRename', 'onRenaming', 'blurCommit', 'renameFocused', 'renameRowTouch', 'renameRowMouse', 'onRootDown', 'rootDownCheck'];
const rjs = ts.transpileModule(`class T {\n${RNAMES.map((n) => methodIn(item, 'SessionRowItem.ets', n)).join('\n')}\n}`, TS).outputText;

type Timer = { run: () => void; pending: () => number };
type RowHost = { self: any; commits: string[][]; cancels: number; timer: Timer; sel: number[][]; selThrows: boolean };
/** 假的行组件:九个方法挂在原型的假对象上;定时器攒着由测试放行;全选记下来;pressInside 用的是真的(来自原样拷贝) */
const buildRow = (): RowHost => {
  const commits: string[][] = [];
  const timers: Array<() => void> = [];
  const sel: number[][] = [];
  const host: RowHost = { self: null, commits, cancels: 0, timer: { run: (): void => { while (timers.length > 0) timers.shift()!(); }, pending: (): number => timers.length }, sel, selThrows: false };
  const T = new Function('setTimeout', 'TouchType', 'MouseButton', 'MouseAction', 'pressInside', `${rjs}\nreturn T;`)(
    (fn: () => void): number => { timers.push(fn); return timers.length; },
    { Down: 'Down', Up: 'Up', Move: 'Move', Cancel: 'Cancel' },
    { Left: 'Left', Right: 'Right' },
    { Press: 'Press', Release: 'Release' },
    down.pressInside,
  ) as new () => any;
  const self = new T();
  self.renameText = '';
  self.renameInitial = '当前名';
  self.renaming = false;
  self.renameDone = false;
  self.renameSelected = false;
  self.renamePressX = -1;
  self.renamePressY = -1;
  self.rootDownRev = 0;
  self.rootDownX = -1;
  self.rootDownY = -1;
  self.renameCtl = {
    setTextSelection: (a: number, b: number): void => { if (host.selThrows) { throw new Error('not attached'); } sel.push([a, b]); },
  };
  self.onRename = (id: string, title: string): void => { commits.push([id, title]); };
  self.rowId = (): string => 'sess-1';
  self.onCancelRename = (): void => { host.cancels += 1; };
  host.self = self;
  return host;
};
const entered = (h: RowHost, initial: string): void => {
  h.self.renameInitial = initial;
  h.self.renaming = true;
  h.self.onRenaming();
};
/** 根上报一次按下:序号加一、坐标写进 AppStorage(真的走 noteRootDown), 框里的 @StorageProp 跟着变(真机上是框架同步过来的), 再跑 @Watch */
const rootDown = (h: RowHost, x: number, y: number): void => {
  down.noteRootDown(x, y);
  h.self.rootDownX = store.get(down.ROOT_DOWN_X);
  h.self.rootDownY = store.get(down.ROOT_DOWN_Y);
  h.self.rootDownRev = store.get(down.ROOT_DOWN_REV);
  h.self.onRootDown();
};
/** 落在框里的触摸按下(先于根到;真机上是那一行的 onTouch) */
const insideTouch = (h: RowHost, x: number, y: number): void => {
  h.self.renameRowTouch({ type: 'Down', touches: [{ windowX: x, windowY: y }] });
};

// ---- model/RootDown.ets(经原样拷贝真跑) ----
test('LOC-F3w2 nextRev:旧值读不到 / 负数 / 不是数 → 1;0 → 1;5 → 6;2.7 → 3', (): void => {
  assert.equal(down.nextRev(undefined), 1);
  assert.equal(down.nextRev(-3), 1);
  assert.equal(down.nextRev(Number.NaN), 1);
  assert.equal(down.nextRev(0), 1);
  assert.equal(down.nextRev(5), 6);
  assert.equal(down.nextRev(2.7), 3);
});

test('LOC-F3w2 pressInside:框里记下的按下与根报的那一次坐标相同、或横竖都差不过 3px 算在框里;差 4px 以上、框里还没按下过(-1)不算', (): void => {
  assert.equal(down.pressInside(108, 401, 108, 401), true);
  assert.equal(down.pressInside(105, 398, 108, 401), true);
  assert.equal(down.pressInside(111, 404, 108, 401), true);
  assert.equal(down.pressInside(112, 401, 108, 401), false);
  assert.equal(down.pressInside(108, 405, 108, 401), false);
  assert.equal(down.pressInside(-1, -1, 108, 401), false);
  assert.equal(down.pressInside(-1, -1, -1, -1), false);
});

test('LOC-F3w2 noteRootDown:窗口坐标与「旧序号 + 1」写进 AppStorage 的三个键(键名与重命名框里 @StorageProp 的一致)', (): void => {
  store.clear();
  down.noteRootDown(108, 401);
  down.noteRootDown(1051, 573);
  assert.deepEqual([...store.entries()], [[down.ROOT_DOWN_X, 1051], [down.ROOT_DOWN_Y, 573], [down.ROOT_DOWN_REV, 2]]);
  assert.deepEqual([down.ROOT_DOWN_REV, down.ROOT_DOWN_X, down.ROOT_DOWN_Y], ['rootDownRev', 'rootDownX', 'rootDownY']);
  for (const pin of ["@StorageProp('rootDownRev') @Watch('onRootDown') rootDownRev: number = 0", "@StorageProp('rootDownX') rootDownX: number = -1", "@StorageProp('rootDownY') rootDownY: number = -1"]) {
    assert.ok(item.includes(pin), `SessionRowItem.ets 里没有 ${pin}`);
  }
});

// ---- 全选(components/SessionRowItem.ets 的 renameFocused) ----
test('LOC-F3w2 进入重命名:全选的标记与框里按下的坐标复位', (): void => {
  const h = buildRow();
  entered(h, '一');
  h.self.renameSelected = true;
  h.self.renamePressX = 50;
  h.self.renamePressY = 60;
  entered(h, '二');
  assert.equal(h.self.renameSelected, false);
  assert.equal(h.self.renamePressX, -1);
  assert.equal(h.self.renamePressY, -1);
});

test('LOC-F3w2 拿到焦点就全选, 只做一次:第一次 [0, 名字长度];之后再获焦不再动', (): void => {
  const h = buildRow();
  entered(h, '当前名');
  h.self.renameFocused();
  assert.deepEqual(h.sel, [[0, 3]]);
  h.self.renameFocused();
  assert.deepEqual(h.sel, [[0, 3]]);
});

test('LOC-F3w2 不在重命名时拿到焦点不全选;名字是空串不全选;全选抛错不往外抛', (): void => {
  const h = buildRow();
  h.self.renameText = 'abc';
  h.self.renameFocused();
  assert.deepEqual(h.sel, []);
  entered(h, '');
  h.self.renameFocused();
  assert.deepEqual(h.sel, []);
  entered(h, 'abc');
  h.selThrows = true;
  assert.doesNotThrow((): void => h.self.renameFocused());
  assert.equal(h.self.renameSelected, true);
});

test('LOC-F3w2 重新进入重命名后再获焦会再全选一次', (): void => {
  const h = buildRow();
  entered(h, '一');
  h.self.renameFocused();
  entered(h, '二');
  h.self.renameFocused();
  assert.deepEqual(h.sel, [[0, 1], [0, 1]]);
});

// ---- 记下落在框里的按下 ----
test('LOC-F3w2 落在重命名框里的触摸按下:记下窗口坐标;抬起 / 移动 / 没有触点不记', (): void => {
  const h = buildRow();
  h.self.renameRowTouch({ type: 'Down', touches: [{ windowX: 108, windowY: 401 }] });
  assert.equal(h.self.renamePressX, 108);
  assert.equal(h.self.renamePressY, 401);
  h.self.renameRowTouch({ type: 'Up', touches: [{ windowX: 300, windowY: 300 }] });
  h.self.renameRowTouch({ type: 'Move', touches: [{ windowX: 301, windowY: 301 }] });
  h.self.renameRowTouch({ type: 'Down', touches: [] });
  assert.equal(h.self.renamePressX, 108);
  assert.equal(h.self.renamePressY, 401);
});

test('LOC-F3w2 落在重命名框里的鼠标左键按下:记下窗口坐标;右键按下 / 左键松开不记', (): void => {
  const h = buildRow();
  h.self.renameRowMouse({ button: 'Left', action: 'Press', windowX: 216, windowY: 402 });
  assert.equal(h.self.renamePressX, 216);
  assert.equal(h.self.renamePressY, 402);
  h.self.renameRowMouse({ button: 'Right', action: 'Press', windowX: 300, windowY: 300 });
  h.self.renameRowMouse({ button: 'Left', action: 'Release', windowX: 301, windowY: 301 });
  assert.equal(h.self.renamePressX, 216);
  assert.equal(h.self.renamePressY, 402);
});

// ---- 根上报按下之后 ----
test('LOC-F3w2 根上报按下是推迟着看的:不在重命名时连定时器都不排;在重命名时排一个, 放行前不提交', (): void => {
  const h = buildRow();
  h.self.onRootDown();
  assert.equal(h.timer.pending(), 0);
  entered(h, '旧名');
  h.self.renameText = '新名';
  h.self.onRootDown();
  assert.equal(h.timer.pending(), 1);
  assert.deepEqual(h.commits, []);
  h.timer.run();
  assert.deepEqual(h.commits, [['sess-1', '新名']]);
  assert.equal(h.timer.pending(), 0);
});

test('LOC-F3w2 点到别处(消息流空白处):根报的按下不在框里 → 提交一次;根再报一次(别的会话行)也不再提交', (): void => {
  const h = buildRow();
  entered(h, '旧名');
  h.self.renameText = '新名';
  rootDown(h, 1051, 573);
  h.timer.run();
  rootDown(h, 67, 430);
  h.timer.run();
  assert.deepEqual(h.commits, [['sess-1', '新名']]);
});

test('LOC-F3w2 点到别处时名字没改:提交的是框里现在的名字(空名 / 同名由 Sidebar.doRename 判断, 不发请求)', (): void => {
  const h = buildRow();
  entered(h, '旧名');
  rootDown(h, 1051, 573);
  h.timer.run();
  assert.deepEqual(h.commits, [['sess-1', '旧名']]);
});

test('LOC-F3w2 点在重命名框里(框里那次按下与根报的坐标相同)→ 不提交', (): void => {
  const h = buildRow();
  entered(h, '旧名');
  h.self.renameText = '新名';
  insideTouch(h, 108, 401);
  rootDown(h, 108, 401);
  h.timer.run();
  assert.deepEqual(h.commits, []);
  assert.equal(h.timer.pending(), 0);
});

test('LOC-F3w2 同一次按下被报两遍、坐标差 1–3px 也算在框里;离框里那次按下 4px 就算点到别处', (): void => {
  const h = buildRow();
  entered(h, '旧名');
  insideTouch(h, 108, 401);
  rootDown(h, 111, 404);
  h.timer.run();
  assert.deepEqual(h.commits, []);
  rootDown(h, 112, 401);
  h.timer.run();
  assert.deepEqual(h.commits, [['sess-1', '旧名']]);
});

test('LOC-F3w2 鼠标点 OK(落在框里)→ 根上报不提交;OK 自己的点击提交一次', (): void => {
  const h = buildRow();
  entered(h, '旧名');
  h.self.renameText = '新名';
  h.self.renameRowMouse({ button: 'Left', action: 'Press', windowX: 216, windowY: 402 });
  rootDown(h, 216, 402);
  h.timer.run();
  assert.deepEqual(h.commits, []);
  h.self.fireRename();
  assert.deepEqual(h.commits, [['sess-1', '新名']]);
});

test('LOC-F3w2 先按 × 取消, 之后根再报按下也不提交', (): void => {
  const h = buildRow();
  entered(h, '旧名');
  h.self.renameText = '新名';
  h.self.fireCancelRename();
  rootDown(h, 1051, 573);
  h.timer.run();
  assert.equal(h.cancels, 1);
  assert.deepEqual(h.commits, []);
});

test('LOC-F3w2 回车已经提交、框关了:根上报的按下迟到(放行时已经不在重命名)也不动', (): void => {
  const h = buildRow();
  entered(h, '旧名');
  h.self.renameText = '新名';
  h.self.fireRename();
  h.self.renaming = false;
  rootDown(h, 1051, 573);
  h.self.onRootDown();
  h.timer.run();
  assert.deepEqual(h.commits, [['sess-1', '新名']]);
});

test('LOC-F3w2 根上报的按下已经排上、还没放行时框被别的方式关了(不在重命名了):放行也不提交', (): void => {
  const h = buildRow();
  entered(h, '旧名');
  h.self.onRootDown();
  h.self.renaming = false;
  h.timer.run();
  assert.deepEqual(h.commits, []);
  assert.equal(h.cancels, 0);
});

// ---- 首页根节点与工具栏 ----
const INAMES = ['rootTouch', 'rootMouse'];
const ijs = ts.transpileModule(`class T {\n${INAMES.map((n) => methodIn(index, 'Index.ets', n)).join('\n')}\n}`, TS).outputText;
type IndexHost = { self: any; notes: number[][] };
const buildIndex = (): IndexHost => {
  const notes: number[][] = [];
  const T = new Function('TouchType', 'MouseButton', 'MouseAction', 'noteRootDown', `${ijs}\nreturn T;`)(
    { Down: 'Down', Up: 'Up', Move: 'Move', Cancel: 'Cancel' },
    { Left: 'Left', Right: 'Right' },
    { Press: 'Press', Release: 'Release', Hover: 'Hover' },
    (x: number, y: number): void => { notes.push([x, y]); },
  ) as new () => any;
  return { self: new T(), notes };
};

test('LOC-F3w2 首页根节点:触摸按下(有触点)→ 把触点的窗口坐标报上去;抬起 / 移动 / 没有触点不报', (): void => {
  const h = buildIndex();
  h.self.rootTouch({ type: 'Down', touches: [{ windowX: 1051, windowY: 573 }] });
  h.self.rootTouch({ type: 'Up', touches: [{ windowX: 1051, windowY: 573 }] });
  h.self.rootTouch({ type: 'Move', touches: [{ windowX: 1052, windowY: 573 }] });
  h.self.rootTouch({ type: 'Down', touches: [] });
  assert.deepEqual(h.notes, [[1051, 573]]);
});

test('LOC-F3w2 首页根节点:鼠标左键按下 → 报;右键按下 / 左键松开 / 悬停不报(每个事件的坐标都不一样, 报的是哪一个一看便知)', (): void => {
  const h = buildIndex();
  h.self.rootMouse({ button: 'Right', action: 'Press', windowX: 10, windowY: 10 });
  h.self.rootMouse({ button: 'Left', action: 'Release', windowX: 20, windowY: 20 });
  h.self.rootMouse({ button: 'Left', action: 'Hover', windowX: 30, windowY: 30 });
  h.self.rootMouse({ button: 'Left', action: 'Press', windowX: 1051, windowY: 573 });
  h.self.rootMouse({ button: 'Left', action: 'Release', windowX: 40, windowY: 40 });
  assert.deepEqual(h.notes, [[1051, 573]]);
});

const bjs = ts.transpileModule(`class T {\n${methodIn(toolbar, 'Toolbar.ets', 'btnTouch')}\n}`, TS).outputText;
type BtnHost = { self: any; notes: number[][]; stopped: number[] };
const buildBtn = (): BtnHost => {
  const notes: number[][] = [];
  const stopped: number[] = [];
  const T = new Function('TouchType', 'noteRootDown', `${bjs}\nreturn T;`)(
    { Down: 'Down', Up: 'Up', Move: 'Move', Cancel: 'Cancel' },
    (x: number, y: number): void => { notes.push([x, y]); },
  ) as new () => any;
  return { self: new T(), notes, stopped };
};
const ev = (type: string, h: BtnHost, x = 0, y = 0): { type: string; touches: Array<{ windowX: number; windowY: number }>; stopPropagation: () => void } => ({
  type, touches: [{ windowX: x, windowY: y }], stopPropagation: (): void => { h.stopped.push(h.stopped.length + 1); },
});

test('LOC-F3w2 工具栏按钮区:触摸按下先报给根, 再照旧拦下(不拖窗);抬起 / 移动只拦不报', (): void => {
  const h = buildBtn();
  h.self.btnTouch(ev('Down', h, 60, 60));
  h.self.btnTouch(ev('Up', h, 60, 60));
  h.self.btnTouch(ev('Move', h, 61, 61));
  const noTouch = { type: 'Down', touches: [], stopPropagation: (): void => { h.stopped.push(h.stopped.length + 1); } };
  h.self.btnTouch(noTouch);
  assert.deepEqual(h.notes, [[60, 60]]);
  assert.deepEqual(h.stopped, [1, 2, 3, 4]);
});

// ---- 写法钉住 ----
test('LOC-F3w2 写法:首页根节点(.id(root))在 onKeyEvent 之后挂了触摸与鼠标两个回调, 引了 noteRootDown', (): void => {
  const chain = ".id('root')\n    .width('100%')\n    .height('100%')\n    .focusable(true)\n    .defaultFocus(true)\n    .onKeyEvent((e: KeyEvent): boolean => { return this.onRootKey(e) })\n    .onTouch((e: TouchEvent): void => { this.rootTouch(e) })";
  assert.equal(times(index, chain), 1, '根节点的属性链');
  assert.equal(times(index, "\n    .onMouse((e: MouseEvent): void => { this.rootMouse(e) })\n  }\n"), 1, '根节点的鼠标回调');
  assert.equal(times(index, "import { noteRootDown } from '../model/RootDown'\n"), 1, '引 noteRootDown');
  assert.equal(times(index, '.onTouch('), 1, '首页里只给根节点挂了这一个 onTouch');
});

test('LOC-F3w2 写法:工具栏八处「按钮区不拖窗」都走 btnTouch(e.stopPropagation 只剩 btnTouch 里那一处), 引了 noteRootDown', (): void => {
  assert.equal(times(toolbar, '.onTouch((e: TouchEvent) => { this.btnTouch(e) })'), 8);
  assert.equal(times(toolbar, 'e.stopPropagation()'), 1);
  assert.ok(methodIn(toolbar, 'Toolbar.ets', 'btnTouch').includes('e.stopPropagation()'), 'btnTouch 里仍然拦下');
  assert.equal(times(toolbar, "import { noteRootDown } from '../model/RootDown'\n"), 1);
});

test('LOC-F3w2 写法:重命名框挂了 onFocus;那一行有 id、触摸、鼠标;请求焦点那一步不再全选', (): void => {
  const block = braces(item, '\n      if (this.renaming) {', 'SessionRowItem.ets');
  for (const pin of [
    '.onFocus((): void => { this.renameFocused() })',
    '.onBlur((): void => { this.blurCommit() })',
    ".id('sb-rename-row')",
    '.onTouch((e: TouchEvent): void => { this.renameRowTouch(e) })',
    '.onMouse((e: MouseEvent): void => { this.renameRowMouse(e) })',
  ]) assert.ok(block.includes(pin), `重命名那一行里没有 ${pin}`);
  const tryFn = methodIn(item, 'SessionRowItem.ets', 'focusRenameTry');
  assert.ok(!tryFn.includes('setTextSelection'), 'focusRenameTry 不再全选');
  assert.ok(tryFn.includes("if (!focusControl.requestFocus('sb-rename')) {"), 'focusRenameTry 还是先请求');
  assert.ok(methodIn(item, 'SessionRowItem.ets', 'renameFocused').includes('this.renameCtl.setTextSelection(0, n)'), '全选在 renameFocused 里');
  assert.equal(times(item, "import { pressInside } from '../model/RootDown'\n"), 1);
});

test('LOC-F3w2 原样拷贝 tests/root-down-ets.ts 与 model/RootDown.ets 逐字节相同', (): void => {
  assert.ok(raw(join(etsDir, 'model', 'RootDown.ets')).equals(raw(join(here, 'root-down-ets.ts'))));
});
