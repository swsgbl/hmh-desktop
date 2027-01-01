// POL5(2027-01-01 晚,取证机全面检查):对话框的焦点礼仪 —— Windows ui/dialog.ts useDialogFocus 的镜像。
//   取证机实测:输入框聚焦时按 Ctrl+K,命令面板开了但焦点没进搜索框,之后打的字进了面板背后的输入区;Esc 先被输入框吃掉(失焦),
//   第二下才关面板。这个平台上聚焦中的输入框不会被新节点的 defaultFocus 抢走,只能自己退出编辑态(控制器 stopEditing)。
//   做法:Index 在三个对话框(命令面板 / 快捷键面板 / 设置)打开时记下「哪个输入框拿着焦点」并把 inputHandoffRev 加一 →
//   Composer / Sidebar 搜索框各自 stopEditing;命令面板挂上之后 requestFocus 自己的搜索框;三个对话框全关了 Index 再把焦点还回去。
//   struct 宿主机跑不了:方法体取出来转译后在假对象上真跑(做法同 tests/pol4-menu-scroll.test.ts),其余读源码断言。
// POL5b:同一个晚上在取证机上量出来的第二个问题 —— 输入区聚焦时 Ctrl+/ 与 Ctrl+, 没反应:这个平台上可打印字符连同 Ctrl 一起
//   被文字输入当成一次普通字符插入(onWillInsert 看得到, onKeyEvent 看不到;带字母的 Ctrl+K 照常走按键事件)。
//   做法:Composer 在 onWillInsert 里拦(Ctrl 按着 +「/」或「,」→ 记下是哪个快捷键、返回 false 不落字),Index 挂 watcher 执行。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { focusBackTarget, dialogsClosed, focusBackId, chordInsertHotkey, CHORD_INSERT_GRACE_MS } from './focus-handoff.ts';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const model = lf(join(etsDir, 'model', 'FocusHandoff.ets'));
const mirror = lf(join(here, 'focus-handoff.ts'));
const composer = lf(join(etsDir, 'components', 'Composer.ets'));
const sidebar = lf(join(etsDir, 'pages', 'Sidebar.ets'));
const cmdk = lf(join(etsDir, 'components', 'CmdkPanels.ets'));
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
/** 从 at 起(方法签名 / 回调开头)找到第一个 `{`, 取到配平的 `}`(字符串与注释里的花括号不算) */
function blockFrom(src: string, at: number, file: string, what: string): string {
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
  throw new Error(`${file} 的 ${what} 没有配平`);
}

/** 取出 struct 里的一个方法(行首的 `  <sig>` 到配平的 `}`) */
function method(src: string, sig: string, file: string): string {
  const at = src.indexOf(`\n  ${sig}`);
  assert.ok(at >= 0, `${file} 缺 ${sig}`);
  return blockFrom(src, at + 1, file, sig);
}

/** 假的运行环境:AppStorage / focusControl / setTimeout(收下回调, 由测试决定什么时候跑) */
function world(focused: { composer?: boolean; search?: boolean }) {
  const store: Record<string, unknown> = { composerFocused: focused.composer === true, sbSearchFocused: focused.search === true };
  const requested: string[] = [];
  const timers: Array<() => void> = [];
  const AppStorage = {
    get: <T>(k: string): T => store[k] as T,
    setOrCreate: (k: string, v: unknown): void => { store[k] = v; },
  };
  const focusControl = { requestFocus: (id: string): boolean => { requested.push(id); return true; } };
  const setTimeoutStub = (fn: () => void, _ms: number): void => { timers.push(fn); };
  const T = new Function('AppStorage', 'focusControl', 'setTimeout', 'focusBackTarget', 'dialogsClosed', 'focusBackId',
    `${compile(`class T {\n${method(index, 'private onPanelsChange(): void {', 'Index.ets')}\n${method(index, 'private onSettingsOpenChange(): void {', 'Index.ets')}\n${method(index, 'private noteDialogOpening(): void {', 'Index.ets')}\n${method(index, 'private restoreFocusAfterDialogs(): void {', 'Index.ets')}\n}`)}\nreturn T;`)(AppStorage, focusControl, setTimeoutStub, focusBackTarget, dialogsClosed, focusBackId) as new () => { focusBack: string; focusRestorePending: boolean; cmdkOpen: boolean; shortcutsOpen: boolean; settingsOpen: boolean; onPanelsChange: () => void; onSettingsOpenChange: () => void };
  const self = new T();
  self.focusBack = '';
  self.focusRestorePending = false;
  self.cmdkOpen = false;
  self.shortcutsOpen = false;
  self.settingsOpen = false;
  return { self, store, requested, timers, runTimers: (): void => { while (timers.length > 0) { (timers.shift() as () => void)(); } } };
}

test('纯函数:回哪儿的判定、三个对话框是否全关、回焦的节点 id', () => {
  assert.equal(focusBackTarget(true, false), 'composer');
  assert.equal(focusBackTarget(true, true), 'composer', '两个都聚焦(不会发生)以输入区为先');
  assert.equal(focusBackTarget(false, true), 'search');
  assert.equal(focusBackTarget(false, false), '', '都没有聚焦就不还');
  assert.equal(dialogsClosed(false, false, false), true);
  assert.equal(dialogsClosed(true, false, false), false);
  assert.equal(dialogsClosed(false, true, false), false);
  assert.equal(dialogsClosed(false, false, true), false);
  assert.equal(focusBackId('composer'), 'composer-input');
  assert.equal(focusBackId('search'), 'sb-search');
  assert.equal(focusBackId(''), '');
});

test('model/FocusHandoff.ets 与 tests/focus-handoff.ts 同构(去掉注释转译之后逐字相同)', () => {
  const code = (src: string): string => ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, removeComments: true } }).outputText;
  assert.equal(code(model).replace(/\s+/g, ' ').trim(), code(mirror).replace(/\s+/g, ' ').trim());
});

test('输入区聚焦时开命令面板:记账 + 通知让出焦点;关掉之后焦点回到输入区', () => {
  const w = world({ composer: true });
  w.self.cmdkOpen = true;
  w.self.onPanelsChange();
  assert.equal(w.self.focusBack, 'composer', '打开之前拿着焦点的是输入区');
  assert.equal(w.store['inputHandoffRev'], 1, '通知了一次(输入区据此退出编辑态)');
  assert.equal(w.store['menuKbCovered'], true, 'LOC-F3l 的通知照旧');
  assert.equal(w.timers.length, 0, '开着的时候不还焦');
  w.self.cmdkOpen = false;
  w.self.onPanelsChange();
  assert.equal(w.timers.length, 1, '全关了 → 排一次还焦');
  w.runTimers();
  assert.deepEqual(w.requested, ['composer-input']);
  assert.equal(w.self.focusBack, '', '记账用掉');
});

test('命令面板 →「打开设置」:中间那一瞬全关了也不还焦, 记账留给最后关的设置层', () => {
  const w = world({ composer: true });
  w.self.cmdkOpen = true;
  w.self.onPanelsChange();
  w.self.cmdkOpen = false;      // 面板先关(onClose)
  w.self.onPanelsChange();
  w.self.settingsOpen = true;   // 紧接着设置层开(onRun)—— 还焦的那一拍还没到
  w.self.onSettingsOpenChange();
  w.runTimers();
  assert.deepEqual(w.requested, [], '设置层开着:不还');
  assert.equal(w.self.focusBack, 'composer', '记账留着');
  assert.equal(w.store['inputHandoffRev'], 2, '设置层打开又通知了一次(侧栏搜索框若聚焦也让出来)');
  w.self.settingsOpen = false;
  w.self.onSettingsOpenChange();
  w.runTimers();
  assert.deepEqual(w.requested, ['composer-input']);
  assert.equal(w.self.focusBack, '');
});

test('侧栏搜索框聚焦时开快捷键面板:之后焦点回到搜索框;没有任何输入框聚焦时开设置:通知照发、不还焦', () => {
  const w = world({ search: true });
  w.self.shortcutsOpen = true;
  w.self.onPanelsChange();
  assert.equal(w.self.focusBack, 'search');
  w.self.shortcutsOpen = false;
  w.self.onPanelsChange();
  w.runTimers();
  assert.deepEqual(w.requested, ['sb-search']);
  const n = world({});
  n.self.settingsOpen = true;
  n.self.onSettingsOpenChange();
  assert.equal(n.self.focusBack, '', '没得还');
  assert.equal(n.store['inputHandoffRev'], 1, '通知照发(没聚焦的输入框这一下什么都不发生)');
  n.self.settingsOpen = false;
  n.self.onSettingsOpenChange();
  n.runTimers();
  assert.deepEqual(n.requested, []);
});

test('输入区 / 侧栏搜索框收到通知就退出编辑态;输入区发布自己的焦点;命令面板挂上之后请焦点进搜索框', () => {
  assert.ok(composer.includes("@StorageProp('inputHandoffRev') @Watch('onInputHandoff') handoffRev: number = 0"), '输入区挂了通知');
  assert.ok(method(composer, 'private onInputHandoff(): void {', 'Composer.ets').includes('this.taCtl.stopEditing()'), '输入区:控制器退出编辑态');
  assert.ok(composer.includes("this.focused = true\n                AppStorage.setOrCreate('composerFocused', true)"), '输入区聚焦时发布');
  assert.ok(composer.includes("this.focused = false\n                AppStorage.setOrCreate('composerFocused', false)"), '输入区失焦时发布');
  assert.ok(sidebar.includes("@StorageProp('inputHandoffRev') @Watch('onInputHandoff') handoffRev: number = 0"), '侧栏搜索框挂了通知');
  assert.ok(method(sidebar, 'private onInputHandoff(): void {', 'Sidebar.ets').includes('this.searchCtl.stopEditing()'), '侧栏搜索框:控制器退出编辑态');
  assert.ok(sidebar.includes("onFocus(() => { tipHide(); this.searchFocus = true; AppStorage.setOrCreate('sbSearchFocused', true); this.searchOnFocus() })"), '侧栏搜索框聚焦发布(原有)');
  assert.ok(cmdk.includes('aboutToAppear(): void {\n    this.focusSearch(2)\n  }'), '命令面板挂上之后请焦点');
  assert.ok(method(cmdk, 'private focusSearch(tries: number): void {', 'CmdkPanels.ets').includes("focusControl.requestFocus('tip-cmdk-search')"), '请进搜索框');
});

test('Index:两个面板与设置层都接在焦点礼仪上;导入三个纯函数', () => {
  assert.ok(index.includes("import { focusBackTarget, dialogsClosed, focusBackId } from '../model/FocusHandoff'"));
  assert.ok(index.includes("@StorageProp('settingsOpen') @Watch('onSettingsOpenChange') settingsOpen: boolean = false"), '设置层开 / 关有 watcher');
  assert.ok(index.includes("@State @Watch('onPanelsChange') cmdkOpen: boolean = false"), '命令面板(原有)');
  assert.ok(index.includes("@State @Watch('onPanelsChange') shortcutsOpen: boolean = false"), '快捷键面板(原有)');
  assert.equal(count(index, 'this.noteDialogOpening()'), 2, '开:两个面板 / 设置层各一处');
  assert.equal(count(index, 'this.restoreFocusAfterDialogs()'), 2, '关:两个面板 / 设置层各一处');
});

/** POL5b:onInsertHotkey 在假对象上真跑(openShortcuts / anyModal / closeAllLayers / openSettingsLayer 用桩记下调用) */
function insertWorld(open: { shortcuts?: boolean; settings?: boolean; modal?: boolean }) {
  const store: Record<string, unknown> = {};
  const calls: string[] = [];
  const AppStorage = {
    get: <T>(k: string): T => store[k] as T,
    setOrCreate: (k: string, v: unknown): void => { store[k] = v; },
  };
  const T = new Function('AppStorage',
    `${compile(`class T {\n${method(index, 'private onInsertHotkey(): void {', 'Index.ets')}\n}`)}\nreturn T;`)(AppStorage) as new () => { shortcutsOpen: boolean; settingsOpen: boolean; onInsertHotkey: () => void };
  const self = new T();
  self.shortcutsOpen = open.shortcuts === true;
  self.settingsOpen = open.settings === true;
  const host = self as unknown as Record<string, unknown>;
  host['openShortcuts'] = (): void => { calls.push('openShortcuts'); };
  host['anyModal'] = (): boolean => { calls.push('anyModal'); return open.modal === true; };
  host['closeAllLayers'] = (): void => { calls.push('closeAllLayers'); };
  host['openSettingsLayer'] = (): void => { calls.push('openSettingsLayer'); };
  return { self, store, calls };
}

test('POL5b 纯函数:Ctrl 按着(或刚松开不到宽限期)时插进来的「/」「,」→ 哪个快捷键;别的情况空串 = 照常插入', () => {
  const far = 1000000000;   // 距上一次松开很久 / 从没松开过
  assert.equal(chordInsertHotkey('/', true, far), 'shortcuts');
  assert.equal(chordInsertHotkey(',', true, far), 'settings');
  assert.equal(chordInsertHotkey('/', false, 15), 'shortcuts', 'Ctrl 刚松开 15 毫秒就到了(界面线程忙时按键事件攒着送):仍算');
  assert.equal(chordInsertHotkey(',', false, CHORD_INSERT_GRACE_MS), 'settings', '正好在宽限期上:仍算');
  assert.equal(chordInsertHotkey('/', false, CHORD_INSERT_GRACE_MS + 1), '', '过了宽限期:普通字符');
  assert.equal(chordInsertHotkey(',', false, 150), '', '人松开 Ctrl 再去按「,」:普通字符');
  assert.equal(chordInsertHotkey('/', false, far), '', '没按 Ctrl:普通字符');
  assert.equal(chordInsertHotkey('a', true, far), '', 'Ctrl+a 不是这两个');
  assert.equal(chordInsertHotkey('k', true, far), '', 'Ctrl+K 走按键事件,不从这儿进');
  assert.equal(chordInsertHotkey('.', true, far), '', '句号');
  assert.equal(chordInsertHotkey('//', true, far), '', '整段插入(粘贴)不算');
  assert.equal(chordInsertHotkey('', true, far), '');
  assert.equal(CHORD_INSERT_GRACE_MS, 60);
});

test('POL5b Index:onInsertHotkey 的开关规则与 onRootKey 里那两行一字不差', () => {
  let w = insertWorld({});
  w.store['insertHotkey'] = 'shortcuts';
  w.self.onInsertHotkey();
  assert.deepEqual(w.calls, ['openShortcuts'], '快捷键面板没开 → 开');
  w = insertWorld({ shortcuts: true });
  w.store['insertHotkey'] = 'shortcuts';
  w.self.onInsertHotkey();
  assert.equal(w.self.shortcutsOpen, false, '快捷键面板开着 → 关(自身切换)');
  assert.deepEqual(w.calls, []);
  w = insertWorld({ settings: true, modal: true });
  w.store['insertHotkey'] = 'settings';
  w.self.onInsertHotkey();
  // 关的是 AppStorage 里那一份:真机上 Index.settingsOpen 是 @StorageProp,由它单向同步过来(假对象上没有这一步)
  assert.equal(w.store['settingsOpen'], false, '设置开着 → Ctrl+, = 关(写回 AppStorage)');
  assert.deepEqual(w.calls, [], '关设置不看别的浮层');
  w = insertWorld({ modal: true });
  w.store['insertHotkey'] = 'settings';
  w.self.onInsertHotkey();
  assert.deepEqual(w.calls, ['anyModal'], '设置没开、别的浮层开着 → 忽略');
  w = insertWorld({});
  w.store['insertHotkey'] = 'settings';
  w.self.onInsertHotkey();
  assert.deepEqual(w.calls, ['anyModal', 'closeAllLayers', 'openSettingsLayer'], '都没开 → 关掉全部浮层再开设置');
  w = insertWorld({});
  w.store['insertHotkey'] = 'nonsense';
  w.self.onInsertHotkey();
  assert.deepEqual(w.calls, [], '不认识的值什么都不做');
});

test('POL5b Composer:落笔之前拦下 Ctrl+/ 与 Ctrl+,(字不落进输入区);刚松开 Ctrl 的宽限;粘贴与 Shift 放行;Index 挂了接收的 watcher', () => {
  const willSig = '.onWillInsert((v: InsertValue): boolean => {';
  const keySig = '.onKeyEvent((e: KeyEvent): boolean => {';
  const willAt = composer.indexOf(willSig);
  // 输入区 TextArea 自己的那个 onKeyEvent:att-picker 上还有一个(更靠前),取 TextArea 上的(跟在 onWillInsert 之后)
  const keyAt = composer.indexOf(keySig, willAt);
  assert.ok(willAt >= 0 && keyAt >= 0 && keyAt - willAt < 1200, 'Composer.ets 的 TextArea 挂了 onWillInsert 与 onKeyEvent');
  const arrow = (at: number, name: string): string => blockFrom(composer, at, 'Composer.ets', name).slice(name.length + 2, -1);   // 去掉 ".onWillInsert(" 与末尾 "}"
  const store: Record<string, unknown> = { insertHotkeyRev: 3 };
  const AppStorage = {
    get: <T>(k: string): T => store[k] as T,
    setOrCreate: (k: string, v: unknown): void => { store[k] = v; },
  };
  let now = 1000000;
  const FakeDate = { now: (): number => now };
  const KeyType = { Down: 0, Up: 1 };
  const quiet = { info: (): void => {} };
  type Ta = { ctrlHeld: boolean; shiftHeld: boolean; pasteArmed: boolean; onWill: (v: { insertValue: string }) => boolean; onKey: (e: { keyCode: number; type: number }) => boolean };
  const T = new Function('AppStorage', 'chordInsertHotkey', 'Date', 'KeyType', 'console',
    `${compile(`class T {\n  public ctrlHeld: boolean = false\n  public shiftHeld: boolean = false\n  public ctrlUpAt: number = 0\n  public pasteArmed: boolean = false\n  public onWill = ${arrow(willAt, 'onWillInsert')}\n  public onKey = ${arrow(keyAt, 'onKeyEvent')}\n}`)}\nreturn T;`)(AppStorage, chordInsertHotkey, FakeDate, KeyType, quiet) as unknown as new () => Ta;
  const key = (ta: Ta, keyCode: number, down: boolean): void => { assert.equal(ta.onKey({ keyCode, type: down ? 0 : 1 }), false, '按键回调从不吃事件'); };
  const will = (ta: Ta, s: string): boolean => ta.onWill({ insertValue: s });

  // 没按 Ctrl:「/」「,」照常插入,不通知
  const a = new T();
  assert.equal(will(a, '/'), true);
  assert.equal(will(a, ','), true);
  assert.equal(store['insertHotkeyRev'], 3, '没通知');
  // Ctrl 按着:不落字,通知是哪个快捷键
  key(a, 2072, true);
  assert.equal(a.ctrlHeld, true);
  assert.equal(will(a, '/'), false, 'Ctrl+/:不落字');
  assert.equal(store['insertHotkey'], 'shortcuts');
  assert.equal(store['insertHotkeyRev'], 4, '通知了一次');
  assert.equal(will(a, ','), false, 'Ctrl+, :不落字');
  assert.equal(store['insertHotkey'], 'settings');
  assert.equal(store['insertHotkeyRev'], 5);
  assert.equal(will(a, 'a'), true, 'Ctrl 按着插别的字符:照常(Ctrl+K 等走按键事件,不在这儿)');
  assert.equal(will(a, '//'), true, '整段插入:照常');
  assert.equal(store['insertHotkeyRev'], 5, '没通知');
  // Ctrl 松开之后:宽限期内到的仍算(系统把按键事件攒着送时,提交比松开还晚 10–15 毫秒);过了宽限期是普通字符
  now += 400;
  key(a, 2072, false);
  assert.equal(a.ctrlHeld, false);
  now += 15;
  assert.equal(will(a, '/'), false, '松开 15 毫秒:仍算 Ctrl+/');
  assert.equal(store['insertHotkeyRev'], 6);
  now += 200;
  assert.equal(will(a, ','), true, '松开 215 毫秒:普通的「,」');
  assert.equal(store['insertHotkeyRev'], 6, '没通知');
  // 粘贴:Ctrl+V 的 V 走按键回调 → 紧接着的插入照常(哪怕正好是一个「/」),用掉就清;V 没来提交时下一次 Ctrl 按下也清
  const p = new T();
  key(p, 2038, true);
  assert.equal(p.pasteArmed, false, '没按 Ctrl 的 V:不是粘贴');
  key(p, 2072, true);
  key(p, 2038, true);
  assert.equal(p.pasteArmed, true, 'Ctrl+V');
  assert.equal(will(p, '/'), true, '粘贴一个「/」:照常');
  assert.equal(p.pasteArmed, false, '用掉了');
  assert.equal(will(p, ','), false, '下一次是 Ctrl+,');
  key(p, 2038, true);
  assert.equal(p.pasteArmed, true, 'Ctrl+V(剪贴板空,没有提交)');
  key(p, 2072, false);
  key(p, 2072, true);
  assert.equal(p.pasteArmed, false, '下一次 Ctrl 按下:清');
  assert.equal(will(p, '/'), false, '之后的 Ctrl+/ 照拦');
  // Shift 按着(Ctrl+Shift+7 之类打出来的字符):不算快捷键
  const s = new T();
  key(s, 2047, true);
  key(s, 2072, true);
  assert.equal(will(s, '/'), true, 'Ctrl+Shift+/ 是字符');
  assert.equal(will(s, ','), true);
  key(s, 2047, false);
  key(s, 2072, false);
  // 源码:导入、Index 的 watcher
  assert.ok(composer.includes("import { chordInsertHotkey } from '../model/FocusHandoff'"), '输入区导入判定函数');
  assert.ok(index.includes("@StorageProp('insertHotkeyRev') @Watch('onInsertHotkey') insertHotkeyRev: number = 0"), 'Index 挂了 watcher');
  assert.ok(!index.includes('POL5KEY-TEMP') && !composer.includes('POL5B-TEMP'), '量键盘用的临时日志已删');
});
