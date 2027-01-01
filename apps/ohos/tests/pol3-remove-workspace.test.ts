// POL3(2027-01-01, 全面检查时发现的共同缺口: 两端桌面应用都不能移除工作区 —— 添加错了的 / 不再用的只能一直留着。
//   内核早有 POST /api/workspaces/delete, 网页版工作区页每行有「×」)。两端一起补, 做法 = 网页版 .wsx: 工作区行尾一枚叉,
//   只从列表移除(磁盘上的文件与归在这个工作区下的会话都不动, 想再用再添加一次就行, 所以不设确认框); 当前工作区那行照画但禁用
//   (内核拒删当前工作区, 不给一个只会报错的按钮)。深开鸿这边三个工作区菜单(工具栏 ▾ / 侧栏 / 文件页)都放叉, 执行统一在
//   Sidebar.doRemoveWs。struct 宿主机跑不了: 方法体取出来转译后在假对象上真跑(做法同 tests/pol2-workspace-menu.test.ts),
//   其余读源码断言。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { wsMenuEntries, wsRemoveErrorKey } from './session-list.ts';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const menu = lf(join(etsDir, 'components', 'Menu.ets'));
const pane = lf(join(etsDir, 'components', 'FilesPane.ets'));
const index = lf(join(etsDir, 'pages', 'Index.ets'));
const side = lf(join(etsDir, 'pages', 'Sidebar.ets'));
const demo = lf(join(etsDir, 'model', 'DemoRuntime.ets'));
const i18n = lf(join(etsDir, 'model', 'I18n.ets'));
const compile = (src: string): string => ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText;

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
/** 假的 AppStorage: 记下每次写入 */
function fakeStorage(): { bag: Record<string, unknown>; writes: Array<[string, unknown]>; AppStorage: { get: (k: string) => unknown; setOrCreate: (k: string, v: unknown) => void } } {
  const bag: Record<string, unknown> = {};
  const writes: Array<[string, unknown]> = [];
  return {
    bag, writes,
    AppStorage: {
      get: (k: string): unknown => bag[k],
      setOrCreate: (k: string, v: unknown): void => { bag[k] = v; writes.push([k, v]); },
    },
  };
}
type Ws = { id: string; name: string; path: string };
const WS: Ws[] = [{ id: 'ws-a', name: 'one', path: '/srv/one' }, { id: 'ws-b', name: 'other', path: '/srv/other' }];

test('词条: 移除工作区的五条, 中英各一条', () => {
  assert.deepEqual(values('dock.wsRemoveAria'), ['移除工作区 {n}', 'Remove workspace {n}']);
  assert.deepEqual(values('dock.wsRemoveOff'), ['当前工作区(先切换到别的工作区才能移除)', 'Active workspace (switch to another one before removing)']);
  assert.deepEqual(values('dock.wsRemoved'), ['已移除工作区「{n}」', 'Workspace "{n}" removed']);
  assert.deepEqual(values('dock.wsRemoveActive'), ['当前工作区不能移除,请先切换到别的工作区。', 'The active workspace cannot be removed. Switch to another workspace first.']);
  assert.deepEqual(values('dock.wsRemoveLast'), ['至少要保留一个工作区。', 'At least one workspace must remain.']);
});

test('wsMenuEntries: 给了模板 → 非当前工作区的行带「移除 <名字>」, 当前那行叉禁用并说明; 不给模板 = 以前的样子(没有叉)', () => {
  const es = wsMenuEntries(WS, 'ws-a', '选择工作区', '添加工作区…', '移除工作区 {n}', '当前工作区');
  assert.deepEqual(es.map((e) => [e.id, e.removeAria, e.removeOff]), [
    ['head', '', false], ['ws:ws-a', '当前工作区', true], ['ws:ws-b', '移除工作区 other', false], ['sep', '', false], ['add', '', false],
  ]);
  assert.deepEqual(es.map((e) => [e.id, e.label, e.icon, e.checked, e.meta]), [
    ['head', '选择工作区', '', false, ''], ['ws:ws-a', 'one', 'folder-open', true, '/srv/one'], ['ws:ws-b', 'other', 'folder', false, '/srv/other'], ['sep', '', '', false, ''], ['add', '添加工作区…', 'plus', false, ''],
  ], '其余字段不变');
  const old = wsMenuEntries(WS, 'ws-a', '选择工作区', '添加工作区…');
  assert.deepEqual(old.map((e) => e.removeAria), ['', '', '', '', '']);
  assert.deepEqual(old.map((e) => e.removeOff), [false, false, false, false, false]);
});

test('wsRemoveErrorKey: 内核拒删的两条原文 → 词条键; 别的 → 空', () => {
  assert.equal(wsRemoveErrorKey('cannot delete the active workspace'), 'dock.wsRemoveActive');
  assert.equal(wsRemoveErrorKey('Cannot Delete the Active Workspace'), 'dock.wsRemoveActive', '不分大小写');
  assert.equal(wsRemoveErrorKey('at least one workspace must remain'), 'dock.wsRemoveLast');
  assert.equal(wsRemoveErrorKey('HTTP 500'), '');
  assert.equal(wsRemoveErrorKey(''), '');
});

test('Menu: 行尾「移除」叉 —— 禁用的点了没反应; 能移除的 → 信号 = 「remove:」+ 项 id, menuRev 加一', () => {
  assert.ok(menu.includes("  removeAria: string = ''"), 'MenuItem.removeAria');
  assert.ok(menu.includes('  removeOff: boolean = false'), 'MenuItem.removeOff');
  // POL4 起行列表在 @Builder menuBody 里(内容超高时装进 Scroll)
  const row = menu.slice(menu.indexOf("if (m.removeAria !== '') {", menu.indexOf('menuBody() {')));
  assert.ok(row.length > 0, '行里有 removeAria 的分支');
  const rowEnd = row.indexOf('.width(\'100%\')');
  const x = row.slice(0, rowEnd);
  assert.ok(x.includes("LucideIcon({ name: 'x', side: 12"), '叉 = Lucide x 12');
  assert.ok(x.includes('.opacity(m.removeOff ? 0.35 : 1)'), '禁用的叉画得淡');
  assert.ok(x.includes('.accessibilityText(m.removeAria)'), '无障碍文字 = 词条');
  assert.ok(x.includes('this.pickRemove(m)'), '点叉走 pickRemove(不走行的 pick)');
  const st = fakeStorage();
  const js = compile(`class T {\n${method(menu, 'private pickRemove(m: MenuItem): void {', 'Menu.ets')}\n}`);
  const T = new Function('AppStorage', 'MENU_REMOVE_PREFIX', `${js}\nreturn T;`)(st.AppStorage, 'remove:') as new () => { signalKey: string; pickRemove: (m: { id: string; removeOff: boolean }) => void };
  const self = new T();
  self.signalKey = 'wsReq';
  self.pickRemove({ id: 'ws-b', removeOff: true });
  assert.deepEqual(st.writes, [], '禁用: 不发信号、不动 menuRev');
  st.bag['menuRev'] = 4;
  self.pickRemove({ id: 'ws-b', removeOff: false });
  assert.deepEqual(st.writes, [['wsReq', 'remove:ws-b'], ['menuRev', 5]], '信号值带前缀, 菜单照常关');
  const fn = menu.match(/export function menuRemoveId\([\s\S]*?\n\}\n/);
  assert.ok(fn !== null, 'Menu.ets 里有 menuRemoveId');
  // 片段里有 export → 转译成 CommonJS 会往 exports 上挂; 给它一个
  const exported: Record<string, unknown> = {};
  new Function('exports', 'MENU_REMOVE_PREFIX', compile(fn === null ? '' : fn[0]))(exported, 'remove:');
  const menuRemoveId = exported['menuRemoveId'] as (v: string) => string;
  assert.equal(menuRemoveId('remove:ws:ws-a'), 'ws:ws-a');
  assert.equal(menuRemoveId('ws:ws-a'), '');
});

test('工具栏 ▾ 菜单: 每行带叉(当前那行禁用); 信号「remove:ws:<id>」→ wsRemoveReq, 别的还是走 wsUseReq', () => {
  const b = method(index, 'private wsItemsForMenu(): MenuItem[] {', 'Index.ets');
  assert.ok(b.includes("m.removeAria = cur ? this.L('dock.wsRemoveOff') : this.L('dock.wsRemoveAria').replace('{n}', w.name)"), '行尾叉的无障碍文字');
  assert.ok(b.includes('m.removeOff = cur'), '当前工作区那行禁用');
  assert.ok(b.includes('m.meta = whereOfPath(w.path)'), '所在位置(2027-01-01 真机: 工具栏菜单还显示整条路径, 全成了「/data/local/…」)');
  const st = fakeStorage();
  const js = compile(`class T {\n${method(index, 'private runMenuReq(v: string): void {', 'Index.ets')}\n}`);
  const T = new Function('AppStorage', 'MENU_REMOVE_PREFIX', `${js}\nreturn T;`)(st.AppStorage, 'remove:') as new () => { runMenuReq: (v: string) => void };
  new T().runMenuReq('remove:ws:ws-b');
  assert.deepEqual(st.writes, [['wsRemoveReq', 'ws-b'], ['wsRemoveRev', 1]]);
  st.writes.length = 0;
  new T().runMenuReq('remove:doc:rename');
  assert.deepEqual(st.writes, [], '别的前缀的项没有叉, 收到也不当工作区');
  new T().runMenuReq('ws:ws-c');
  assert.deepEqual(st.writes, [['wsUseReq', 'ws-c'], ['wsUseRev', 1]], '点行本身还是切换');
});

test('文件页的工作区菜单: 每行带叉; 信号「remove:<id>」→ 关菜单 + wsRemoveReq', () => {
  const b = method(pane, 'private wsItemsForMenu(): MenuItem[] {', 'FilesPane.ets');
  assert.ok(b.includes("m.removeAria = cur ? this.L('dock.wsRemoveOff') : this.L('dock.wsRemoveAria').replace('{n}', src[i].name)"), '行尾叉的无障碍文字');
  assert.ok(b.includes('m.removeOff = cur'), '当前工作区那行禁用');
  assert.ok(pane.includes('const w = menuWidthFor(items, 264)'), '菜单按实际宽度定位(2027-01-01 真机: 按 264 定位, 加宽后叉那一列被裁在窗口外, 点不到)');
  const st = fakeStorage();
  const js = compile(`class T {\n${method(pane, 'private onMenuPick(): void {', 'FilesPane.ets')}\n}`);
  const T = new Function('AppStorage', 'MENU_REMOVE_PREFIX', `${js}\nreturn T;`)(st.AppStorage, 'remove:') as new () => { wsMenuOpen: boolean; wsCurrent: string; onMenuPick: () => void };
  const self = new T();
  self.wsMenuOpen = true;
  self.wsCurrent = 'ws-a';
  st.bag['wsReq'] = 'remove:ws-b';
  self.onMenuPick();
  assert.equal(self.wsMenuOpen, false, '菜单关掉');
  assert.deepEqual(st.writes, [['wsRemoveReq', 'ws-b'], ['wsRemoveRev', 1]]);
  st.writes.length = 0;
  self.wsMenuOpen = true;
  st.bag['wsReq'] = 'ws-b';
  self.onMenuPick();
  assert.deepEqual(st.writes, [['wsUseReq', 'ws-b'], ['wsUseRev', 1]], '点行本身还是切换(wsUseRev 是另一本账, 这次才第一次加一)');
});

test('侧栏: 自己的菜单点叉 → doRemoveWs; 工具栏 / 文件页发的 wsRemoveReq → doRemoveWs', () => {
  assert.ok(side.includes("@StorageProp('wsRemoveReq') wsRemoveReq: string = ''"), '接 wsRemoveReq');
  assert.ok(side.includes("@StorageProp('wsRemoveRev') @Watch('onWsRemove') wsRemoveRev: number = 0"), '按号触发');
  const items = method(side, 'private wsSideItems(): MenuItem[] {', 'Sidebar.ets');
  assert.ok(items.includes("this.L('dock.wsRemoveAria'), this.L('dock.wsRemoveOff'))"), '侧栏菜单也放叉');
  assert.ok(items.includes('m.removeAria = e.removeAria; m.removeOff = e.removeOff'), '叉的字段带到菜单项上');
  assert.ok(items.includes('m.meta = whereOfPath(e.meta)'), '所在位置(与文件页 / 工具栏同一规则)');
  const onRemove = method(side, 'private onWsRemove(): void {', 'Sidebar.ets');
  assert.ok(onRemove.includes('this.doRemoveWs(id)'), 'wsRemoveReq → doRemoveWs');
  const js = compile(`class T {\n${method(side, 'private onWsSide(): void {', 'Sidebar.ets')}\n}`);
  let got = '';
  const T = new Function('MENU_REMOVE_PREFIX', `${js}\nreturn T;` as string)('remove:') as new () => { wsSideReq: string; wsMenuOpen: boolean; doRemoveWs: (id: string) => void; onWsSide: () => void };
  const self = new T();
  self.doRemoveWs = (id: string): void => { got += id + ';'; };
  self.wsSideReq = 'remove:ws:ws-b';
  self.wsMenuOpen = true;
  self.onWsSide();
  assert.equal(got, 'ws-b;', '项 id = ws:<id> → 去掉前缀');
  assert.equal(self.wsMenuOpen, false, '菜单关掉');
  self.wsSideReq = 'remove:ws:';
  self.onWsSide();
  assert.equal(got, 'ws-b;', '没有 id 的不发');
});

test('Sidebar.doRemoveWs: POST /api/workspaces/delete → 用回执里的新列表发布 + 成功提示; 内核拒删 → 中文说明', async () => {
  const b = method(side, 'private async doRemoveWs(id: string): Promise<void> {', 'Sidebar.ets');
  assert.ok(b.includes("this.store.api().postJson<Object>('/api/workspaces/delete', { id: id } as WsUseReq)"), '调内核的删除接口');
  assert.ok(b.includes("AppStorage.setOrCreate('wsItems', items)"), '发布新列表(三个菜单 / 文件页 / 标题都读它)');
  assert.ok(b.includes("toast(this.L('dock.wsRemoved').replace('{n}', name), 'success')"), '成功提示带着名字');
  assert.ok(b.includes('const key = wsRemoveErrorKey(this.errText(e))'), '拒删的两条原文认出来');
  const js = compile(`class T {\n${b}\n}`);
  const run = async (failWith: string): Promise<{ toasts: string[]; calls: Array<[string, unknown]>; st: ReturnType<typeof fakeStorage>; self: { wsData: { current: string; items: Ws[] }; errMsg: string } }> => {
    const st = fakeStorage();
    st.bag['wsRev'] = 7;
    const toasts: string[] = [];
    const calls: Array<[string, unknown]> = [];
    const dict: Record<string, string> = { 'dock.wsRemoved': '已移除工作区「{n}」', 'dock.wsRemoveActive': '当前工作区不能移除,请先切换到别的工作区。' };
    const T = new Function('AppStorage', 'toast', 'wsRemoveErrorKey', `${js}\nreturn T;`)(st.AppStorage, (t: string): void => { toasts.push(t); }, wsRemoveErrorKey) as new () => { wsData: { current: string; items: Ws[] }; errMsg: string; L: (k: string) => string; errText: (e: unknown) => string; store: { api: () => { postJson: (url: string, body: unknown) => Promise<unknown> } }; doRemoveWs: (id: string) => Promise<void> };
    const self = new T();
    self.wsData = { current: 'ws-a', items: WS };
    self.errMsg = '';
    self.L = (k: string): string => dict[k] ?? k;
    self.errText = (e: unknown): string => (e as Error).message;
    self.store = {
      api: () => ({
        postJson: (url: string, body: unknown): Promise<unknown> => {
          calls.push([url, body]);
          return failWith === '' ? Promise.resolve({ ok: true, current: 'ws-a', items: [WS[0]] }) : Promise.reject(new Error(failWith));
        },
      }),
    };
    await self.doRemoveWs('ws-b');
    return { toasts, calls, st, self };
  };
  const ok = await run('');
  assert.deepEqual(ok.calls, [['/api/workspaces/delete', { id: 'ws-b' }]]);
  assert.deepEqual(ok.self.wsData.items.map((w) => w.id), ['ws-a'], '侧栏自己的数据换新');
  assert.deepEqual(ok.st.bag['wsItems'], [{ id: 'ws-a', name: 'one', path: '/srv/one' }], '发布出去的也是新列表');
  assert.equal(ok.st.bag['wsRev'], 8, 'wsRev 加一');
  assert.deepEqual(ok.toasts, ['已移除工作区「other」'], '成功提示');
  assert.equal(ok.self.errMsg, '');
  const bad = await run('cannot delete the active workspace');
  assert.deepEqual(bad.toasts, [], '失败不提示成功');
  assert.equal(bad.self.errMsg, '当前工作区不能移除,请先切换到别的工作区。', '内核的拒删原文 → 中文说明');
  assert.equal(bad.st.bag['wsItems'], undefined, '失败不改列表');
  const other = await run('HTTP 500');
  assert.equal(other.self.errMsg, 'HTTP 500', '别的错误照 errText');
});

test('演示态: /api/workspaces/delete 也接了(只有当前这一个工作区 → 拒删, 原文同内核)', () => {
  assert.ok(demo.includes("if (method === 'POST' && p === '/api/workspaces/delete') {"), '路由');
  assert.ok(demo.includes("return this.err(400, 'cannot delete the active workspace')"), '拒删原文与内核一致(Sidebar 按它翻成中文)');
});

test('打开工作区菜单时重拉一次工作区列表(2027-01-01 真机: 经接口刚加的工作区, 侧栏 / 文件页的菜单里要等下一次会话刷新才出现)', () => {
  const tb = method(index, 'private onTbReq(): void {', 'Index.ets');
  const ws = tb.slice(tb.indexOf("if (k === 'wsMenu') {"), tb.indexOf("if (k === 'docMenu') {"));
  assert.ok(ws.includes("AppStorage.setOrCreate('wsReloadRev', (AppStorage.get<number>('wsReloadRev') ?? 0) + 1)"), '工具栏 ▾ 打开 → wsReloadRev 加一(Sidebar.onWsReload → refreshWs → 发布 wsItems)');
  assert.ok(side.includes('if (this.wsMenuOpen) { this.publishWs(); this.refreshWs() }'), '侧栏工作区条打开 → refreshWs');
  assert.ok(side.includes('if (this.wsMenuOpen) { this.publishWs() }'), '侧栏工作区条开着时列表重拉完 → 新列表再发给根层渲染的菜单(2027-01-01 真机: 打开后还是旧的 9 行)');
  assert.ok(pane.includes("if (this.wsMenuOpen) { AppStorage.setOrCreate('wsReloadRev', (AppStorage.get<number>('wsReloadRev') ?? 0) + 1) }"), '文件页的工作区弹出钮打开 → wsReloadRev 加一');
});
