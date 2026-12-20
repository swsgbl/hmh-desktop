// LOC-F3w:行内重命名框对齐 Windows 的 RenameInput(components/Sidebar.tsx L55-80;panels.css .session-rename)。
//   基准:打开即 focus + select;回车提交、Esc 取消、失焦提交,只生效一次(done.current);每次挂载 defaultValue = 当前的名字;
//   输入框取代行内容;maxLength 120;font = --hmh-text-body(13)。
//   深开鸿改前(取证机实测, 2026-12-18):不拿焦点、不自动全选、有焦点时 Esc 没反应、点别处不提交、取消后再打开是上一次打到一半的字、
//   输入框另起一行、字号 11。OK / × 是深开鸿多出来的(触屏用), 保留。
// 做法:把 components/SessionRowItem.ets 里的九个方法原文取出来、转译后在假对象上真跑(定时器与焦点请求都是假的, 顺序可控);再钉住写法。宿主机跑。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const item = lf(join(etsDir, 'components', 'SessionRowItem.ets'));
const i18n = lf(join(etsDir, 'model', 'I18n.ets'));
const TS = { compilerOptions: { target: ts.ScriptTarget.ES2020 } };

function skipString(src: string, i: number, quote: string): number {
  let j = i + 1;
  for (; j < src.length; j++) {
    if (src[j] === '\\') j++;
    else if (src[j] === quote) return j;
  }
  return src.length - 1;
}
function braces(src: string, head: string): string {
  const at = src.indexOf(head);
  assert.ok(at >= 0, `SessionRowItem.ets 缺 ${head}`);
  assert.equal(src.indexOf(head, at + 1), -1, `SessionRowItem.ets 里 ${head} 不止一个`);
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
  throw new Error(`SessionRowItem.ets 的 ${head} 没有配平`);
}
const method = (name: string): string => braces(item, `\n  private ${name}(`).slice(1);

const NAMES = ['fireRename', 'fireCancelRename', 'onRenaming', 'focusRename', 'focusRenameTry', 'blurCommit', 'renameKey', 'cancelTouch', 'renameFocused'];
const js = ts.transpileModule(`class T {\n${NAMES.map(method).join('\n')}\n}`, TS).outputText;

type Timer = { run: () => void; pending: () => number };
type Host = {
  self: any; commits: string[][]; cancels: number; timer: Timer; focus: string[]; sel: number[][]; selThrows: boolean; focusOk: boolean[];
};
/** 假的行组件:九个方法挂在原型的假对象上;定时器攒着由测试放行, 焦点请求与全选都记下来;focusOk = 接下来几次请求的结果(用完就当拿到) */
const build = (): Host => {
  const commits: string[][] = [];
  let cancels = 0;
  const timers: Array<() => void> = [];
  const focus: string[] = [];
  const sel: number[][] = [];
  const host: Host = { self: null, commits, cancels: 0, timer: { run: (): void => { while (timers.length > 0) timers.shift()!(); }, pending: (): number => timers.length }, focus, sel, selThrows: false, focusOk: [] };
  const T = new Function('setTimeout', 'focusControl', 'KeyType', 'TouchType', `${js}\nreturn T;`)(
    (fn: () => void): number => { timers.push(fn); return timers.length; },
    { requestFocus: (id: string): boolean => { focus.push(id); return host.focusOk.length > 0 ? host.focusOk.shift()! : true; } },
    { Down: 'Down', Up: 'Up' },
    { Down: 'Down', Up: 'Up', Move: 'Move' },
  ) as new () => any;
  const self = new T();
  self.renameText = '';
  self.renameInitial = '当前名';
  self.renaming = false;
  self.renameDone = false;
  self.renameCtl = {
    setTextSelection: (a: number, b: number): void => { if (host.selThrows) { throw new Error('not attached'); } sel.push([a, b]); },
  };
  self.onRename = (id: string, title: string): void => { commits.push([id, title]); };
  self.rowId = (): string => '';
  self.onCancelRename = (): void => { cancels += 1; host.cancels = cancels; };
  host.self = self;
  return host;
};
const entered = (h: Host, initial: string): void => {
  h.self.renameInitial = initial;
  h.self.renaming = true;
  h.self.onRenaming();
};

// ---- 进入重命名 ----
test('LOC-F3w 进入重命名:文字回到当前的名字、闸复位(改前是上一次打到一半的字)', (): void => {
  const h = build();
  h.self.renameText = '打到一半';
  h.self.renameDone = true;
  entered(h, '当前名');
  assert.equal(h.self.renameText, '当前名');
  assert.equal(h.self.renameDone, false);
});

test('LOC-F3w 离开重命名(onRenaming 收到 false):不改文字', (): void => {
  const h = build();
  entered(h, '当前名');
  h.self.renameText = '新名';
  h.self.renaming = false;
  h.self.onRenaming();
  assert.equal(h.self.renameText, '新名');
});

// ---- 提交与取消 ----
test('LOC-F3w 回车提交:带会话号与新名字调一次;之后再到的一次(失焦)不再提交', (): void => {
  const h = build();
  entered(h, '旧名');
  h.self.rowId = (): string => 'sess-1';
  h.self.renameText = '新名';
  h.self.fireRename();
  h.self.fireRename();
  assert.deepEqual(h.commits, [['sess-1', '新名']]);
});

test('LOC-F3w Esc 取消:取消一次;之后的失焦不再提交', (): void => {
  const h = build();
  entered(h, '旧名');
  h.self.renameText = '新名';
  h.self.fireCancelRename();
  h.self.fireRename();
  assert.equal(h.cancels, 1);
  assert.deepEqual(h.commits, []);
});

test('LOC-F3w 取消也只走一次:Esc 取消之后再到的一次(× 的点击)不再取消', (): void => {
  const h = build();
  entered(h, '旧名');
  h.self.fireCancelRename();
  h.self.fireCancelRename();
  assert.equal(h.cancels, 1);
});

test('LOC-F3w 只生效一次的闸在重新进入重命名后复位', (): void => {
  const h = build();
  entered(h, '一');
  h.self.fireRename();
  entered(h, '二');
  h.self.renameText = '第二个名字';
  h.self.fireRename();
  assert.deepEqual(h.commits.map((c) => c[1]), ['一', '第二个名字']);
});

// ---- 失焦 ----
test('LOC-F3w 失焦提交是推迟的:调用的那一刻不提交, 定时器放行后才提交', (): void => {
  const h = build();
  entered(h, '旧名');
  h.self.renameText = '新名';
  h.self.blurCommit();
  assert.deepEqual(h.commits, []);
  assert.equal(h.timer.pending(), 1);
  h.timer.run();
  assert.deepEqual(h.commits, [['', '新名']]);
  assert.equal(h.timer.pending(), 0);
});

test('LOC-F3w 点 ×:失焦先到、按下后到 —— 按下把闸关上, 放行定时器时不提交', (): void => {
  const h = build();
  entered(h, '旧名');
  h.self.renameText = '新名';
  h.self.blurCommit();
  h.self.cancelTouch({ type: 'Down' });
  h.timer.run();
  assert.equal(h.cancels, 1);
  assert.deepEqual(h.commits, []);
});

test('LOC-F3w 点 ×:按下先到、失焦后到 —— 也只取消、不提交', (): void => {
  const h = build();
  entered(h, '旧名');
  h.self.cancelTouch({ type: 'Down' });
  h.self.blurCommit();
  h.timer.run();
  assert.equal(h.cancels, 1);
  assert.deepEqual(h.commits, []);
});

test('LOC-F3w 点 OK:失焦先到、点击后到 —— 提交一次, 不是两次', (): void => {
  const h = build();
  entered(h, '旧名');
  h.self.renameText = '新名';
  h.self.blurCommit();
  h.self.fireRename();
  h.timer.run();
  assert.deepEqual(h.commits, [['', '新名']]);
});

test('LOC-F3w cancelTouch 只认按下:抬起 / 移动不动作', (): void => {
  const h = build();
  entered(h, '旧名');
  h.self.cancelTouch({ type: 'Up' });
  h.self.cancelTouch({ type: 'Move' });
  assert.equal(h.cancels, 0);
});

// ---- Esc ----
test('LOC-F3w renameKey:Esc 按下 → 取消并拦下(返回 true);Esc 抬起与别的键不拦、不动作', (): void => {
  const h = build();
  entered(h, '旧名');
  assert.equal(h.self.renameKey({ type: 'Down', keyCode: 2070 }), true);
  assert.equal(h.cancels, 1);
  assert.equal(h.self.renameKey({ type: 'Up', keyCode: 2070 }), false);
  assert.equal(h.self.renameKey({ type: 'Down', keyCode: 2054 }), false);
  assert.equal(h.cancels, 1);
});

// ---- 拿焦点与全选 ----
test('LOC-F3w 打开即拿焦点:等 30ms 渲染挂上后请求 sb-rename 一次(全选不在这一步做, 在拿到焦点的那一刻做, 见 renameFocused)', (): void => {
  const h = build();
  entered(h, '当前名');
  h.self.focusRename();
  assert.deepEqual(h.focus, []);
  assert.equal(h.timer.pending(), 1);
  h.timer.run();
  assert.deepEqual(h.focus, ['sb-rename']);
  assert.deepEqual(h.sel, []);
  assert.equal(h.timer.pending(), 0);
});

test('LOC-F3w 没拿到焦点(节点还没挂上)隔 30ms 再试, 拿到为止', (): void => {
  const h = build();
  entered(h, '当前名');
  h.focusOk = [false, false];
  h.self.focusRename();
  h.timer.run();
  assert.deepEqual(h.focus, ['sb-rename', 'sb-rename', 'sb-rename']);
  assert.deepEqual(h.sel, []);
  assert.equal(h.timer.pending(), 0);
});

test('LOC-F3w 一直拿不到焦点:最多请求 6 次就停, 不全选', (): void => {
  const h = build();
  entered(h, '当前名');
  h.focusOk = [false, false, false, false, false, false, false, false];
  h.self.focusRename();
  h.timer.run();
  assert.equal(h.focus.length, 6);
  assert.deepEqual(h.sel, []);
  assert.equal(h.timer.pending(), 0);
});

test('LOC-F3w 定时器放行时已经不在重命名了:不再请求焦点', (): void => {
  const h = build();
  entered(h, '当前名');
  h.self.focusRename();
  h.self.renaming = false;
  h.timer.run();
  assert.deepEqual(h.focus, []);
  assert.deepEqual(h.sel, []);
});

test('LOC-F3w 名字是空串时不全选;全选抛错不往外抛(LOC-F3w2:全选在拿到焦点那一步做)', (): void => {
  const h = build();
  entered(h, '');
  h.self.renameFocused();
  assert.deepEqual(h.sel, []);
  entered(h, 'abc');
  h.selThrows = true;
  assert.doesNotThrow((): void => h.self.renameFocused());
  assert.deepEqual(h.focus, []);
});

/** build 里重命名那一行:`if (this.renaming) {` 按缩进找(方法 onRenaming 里也有一句同文的 if, 缩进不同) */
const renameRow = (): string => braces(item, '\n      if (this.renaming) {');

// ---- 写法钉住 ----
test('LOC-F3w 写法:输入框挂控制器、有 id、字号 13、限长 120、外面一圈 3px、失焦 / Esc / 出现时三个回调', (): void => {
  const head = "TextInput({ text: this.renameText, placeholder: this.tr('side.renamePh'), controller: this.renameCtl })";
  assert.equal(item.split(head).length - 1, 1, '输入框的参数行恰好一处');
  const block = renameRow();
  for (const pin of [
    ".id('sb-rename')",
    '.fontSize(Metrics.fontBody)',
    '.maxLength(120)',
    '.outline({ width: 3, color: this.tc(Th.c.accentFill) })',
    '.onKeyEvent((e: KeyEvent): boolean => this.renameKey(e))',
    '.onBlur((): void => { this.blurCommit() })',
    '.onAppear((): void => { this.focusRename() })',
    '.onTouch((e: TouchEvent): void => { this.cancelTouch(e) })',
  ]) assert.ok(block.includes(pin), `重命名那一行里没有 ${pin}`);
  assert.ok(!block.includes('.fontSize(Metrics.fontSubhead)\n            .backgroundColor('), '输入框的字号不该还是 11');
  assert.ok(!item.includes('placeholder: this.locale'), '占位文字该走字典, 不再手写两种语言');
});

test('LOC-F3w 写法:重命名时原行不渲染;重命名那一行用原行的几何(高 28、左缘 10)', (): void => {
  const a = item.indexOf("        .width('calc(100% - 10px)')\n");
  assert.ok(a >= 0, '原行的属性链');
  const chain = item.slice(a, a + 500);
  assert.ok(chain.includes('.visibility(this.renaming ? Visibility.None : Visibility.Visible)\n        .height(Metrics.listRowH)'), '原行的属性链里 .width 与 .height 之间没有收起的写法');
  const block = renameRow();
  assert.ok(block.includes(".width('calc(100% - 10px)')"), '重命名那一行的宽');
  assert.ok(block.includes('.height(Metrics.listRowH)'), '重命名那一行的高');
  assert.ok(block.includes('.margin({ left: 10 })'), '重命名那一行的左缘');
  assert.ok(!block.includes(".width('100%')\n        .padding({ left: 4, right: 4, bottom: 4 })"), '旧的另起一行的几何该删掉');
});

test('LOC-F3w 写法:请求焦点等 30ms 再发、没拿到最多再试 5 次(条件渲染出来的节点 defaultFocus 不生效)', (): void => {
  const t = method('focusRenameTry');
  assert.ok(t.includes("if (!focusControl.requestFocus('sb-rename')) {"), '先请求, 看结果');
  assert.ok(t.includes('if (done < 5) { setTimeout('), '没拿到再试, 有上限');
  assert.ok(t.includes('if (!this.renaming) { return }'), '不在重命名了就不试');
  assert.ok(!item.includes('.defaultFocus('), '不用 defaultFocus');
  assert.ok(method('focusRename').includes('}, 30)'), '第一次请求等 30ms(渲染挂上之后), 不是 0');
  assert.ok(item.includes("@Prop @Watch('onRenaming') renaming: boolean = false"), '进入重命名靠 @Watch 触发');
});

test('LOC-F3w 占位与无障碍文案走字典, 字典里的值与 Windows 相同', (): void => {
  assert.ok(i18n.includes("'side.renamePh': '会话名称'") && i18n.includes("'side.renamePh': 'Session name'"), 'side.renamePh');
  assert.ok(item.includes(".accessibilityText(this.tr('side.renameAria').replace('{t}', this.title()))"), '输入框的无障碍文案');
});
