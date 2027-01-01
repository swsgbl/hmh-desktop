// POL1d 的深开鸿镜像(2027-01-01; Windows 58d9266): 没有会话时输入框照常可用(占位 = 平常那句), 在空状态下直接打字、回车 / 点发送
//   = 先新建会话、再把文字发进这个新会话。此前没有会话时输入框是禁用的(占位「先新建会话(Ctrl+N)…」, 要先 Ctrl+N)。
//   做法: AppStore.openLocalSession()(本地占位 'web-<now36>' + 开它的流 + 发 openSession 信号)是新建会话的唯一出口 ——
//   Index.newSessionLayer(「新建会话」钮 / Ctrl+N / 菜单)与 WorkspacePane.doSend 的空状态分支都调它(同一个 id: 发进去的会话
//   与界面上选中的是同一个); Index.onSessionOpened 把 'web-' 开头的信号值设为当前会话。
//   struct 宿主机跑不了: 方法体取出来转译后在假对象上真跑(做法同 tests/locf3q-settings-width.test.ts), 其余读源码断言。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const here = dirname(fileURLToPath(import.meta.url));
const etsDir = join(here, '..', 'entry', 'src', 'main', 'ets');
const lf = (p: string): string => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const store = lf(join(etsDir, 'model', 'AppStore.ets'));
const index = lf(join(etsDir, 'pages', 'Index.ets'));
const pane = lf(join(etsDir, 'pages', 'WorkspacePane.ets'));
const composer = lf(join(etsDir, 'components', 'Composer.ets'));
const i18n = lf(join(etsDir, 'model', 'I18n.ets'));
const count = (s: string, needle: string): number => s.split(needle).length - 1;

/** 跳过一个字符串(从引号起到配对的引号止; 反斜杠转义的不算) */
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
/** 一个假的 AppStorage: 记下每次写入 */
function fakeStorage(): { bag: Record<string, unknown>; AppStorage: { get: (k: string) => unknown; setOrCreate: (k: string, v: unknown) => void } } {
  const bag: Record<string, unknown> = {};
  const AppStorage = {
    get: (k: string): unknown => bag[k],
    setOrCreate: (k: string, v: unknown): void => { bag[k] = v; },
  };
  return { bag, AppStorage };
}

test('openLocalSession: 新的本地占位 id、用这个 id 开流、发 openSession 信号, 并把它返回', () => {
  const js = ts.transpileModule(`class T {\n${method(store, 'openLocalSession(): string {', 'AppStore.ets')}\n}`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  const { bag, AppStorage } = fakeStorage();
  const newLocalSessionId = (nowMs: number): string => 'web-' + nowMs.toString(36);
  type Host = { calls: string[]; startSse: (id: string) => void; openLocalSession: () => string };
  const T = new Function('AppStorage', 'newLocalSessionId', `${js}\nreturn T;`)(AppStorage, newLocalSessionId) as new () => Host;
  const self = new T();
  self.calls = [];
  self.startSse = (id: string): void => { self.calls.push(id); };
  const id = self.openLocalSession();
  assert.match(id, /^web-[0-9a-z]+$/, '本地占位 id');
  assert.deepEqual(self.calls, [id], '开的是这个 id 的流');
  assert.equal(bag['openSessionReq'], id, '信号里带的就是这个 id');
  assert.equal(bag['openSessionRev'], 1, '信号计数 +1');
  self.openLocalSession();
  assert.equal(bag['openSessionRev'], 2, '再新建一次再 +1');
});

test('Index.onSessionOpened: openSession 信号带的是本地占位 id 时, 把它设为当前会话; 服务端会话 id 不动; 窄窗抽屉照旧收起', () => {
  const js = ts.transpileModule(`class T {\n${method(index, 'private onSessionOpened(): void {', 'Index.ets')}\n}`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  const { bag, AppStorage } = fakeStorage();
  type Host = { activeId: string; drawerOpen: boolean; onSessionOpened: () => void };
  const T = new Function('AppStorage', `${js}\nreturn T;`)(AppStorage) as new () => Host;
  const self = new T();
  self.activeId = '';
  self.drawerOpen = false;
  bag['openSessionReq'] = 'web-q0zd9w';
  self.onSessionOpened();
  assert.equal(self.activeId, 'web-q0zd9w', '空状态下发送: 新会话成为当前会话');
  bag['openSessionReq'] = '2026-12-31T14-32-13-q0zd8w';
  self.onSessionOpened();
  assert.equal(self.activeId, 'web-q0zd9w', '服务端会话 id 不经这里(Index 自己 / 侧栏已设过)');
  bag['openSessionReq'] = 'web-q0zd9w';
  self.drawerOpen = true;
  self.onSessionOpened();
  assert.equal(self.drawerOpen, false, '窄窗抽屉收起');
});

test('doSend: 没有会话 → 先 openLocalSession, 任务体与两张失败卡都用这个会话 id', () => {
  const b = method(pane, 'private async doSend(): Promise<void> {', 'WorkspacePane.ets');
  assert.ok(b.includes("const sid = this.activeId !== '' ? this.activeId : this.store.openLocalSession()"), '没有会话 → 先新建(与「新建会话」钮同一个函数)');
  assert.ok(b.includes('sessionId: sid }'), '任务体带的就是这个会话 id');
  assert.equal(count(b, 'this.store.pushSendError('), 2, '两张失败卡');
  assert.equal(count(b, ", sid, this.L('err.noRun'))"), 2, '失败卡的会话也是这个 id');
  assert.equal(count(b, 'openLocalSession('), 1, '发送路径上只有一个新建出口');
});

test('输入框: 没有会话时照常可用, 占位与平常同一句; 「+」附件钮仍禁用', () => {
  // 输入框那一段: 从 TextArea 起到它的 onChange 止(终点从起点之后找 —— 输入卡里别的控件也有 .onChange((v: string) => {))
  const taStart = composer.indexOf('TextArea({ text:');
  const ta = composer.slice(taStart, composer.indexOf('.onChange((v: string) => {', taStart));
  assert.ok(taStart >= 0 && ta.length > 200, '找到了输入框那一段');
  assert.equal(ta.includes('this.noSession'), false, '输入框不再看有没有会话');
  const plus = composer.slice(composer.indexOf("LucideIcon({ name: 'plus'"), composer.indexOf("LucideIcon({ name: 'plus'") + 900);
  assert.ok(plus.includes('.opacity(this.noSession ? 0.4 : 1)'), '「+」钮: 没有会话仍压淡');
  assert.ok(plus.includes('if (!this.noSession) {'), '「+」钮: 没有会话点了不展开');
  assert.equal(method(composer, 'private placeholder(): string {', 'Composer.ets').includes('noSession'), false, '占位不看有没有会话');
  assert.equal(count(i18n, "'comp.phNoSession'"), 0, '「先新建会话」占位词条取消');
});

test('新建会话只有一个出口: Index.newSessionLayer 也走 store.openLocalSession, 不再自己造 id', () => {
  const n = method(index, 'private newSessionLayer(): void {', 'Index.ets');
  assert.ok(n.includes('this.activeId = this.store.openLocalSession()'), '采用它返回的 id');
  // 2027-01-01 复查抓到: 改完后函数末尾还留着两行用局部变量 id 重发信号的代码(id 已不在 —— 设备上编不过; 宿主机单测不编译 .ets)
  assert.equal(/\bid\b/.test(n.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, '')), false, '不再引用局部变量 id(信号由 openLocalSession 发, 这里没有第二遍)');
  assert.equal(n.includes("AppStorage.setOrCreate('openSessionReq'"), false, '这里不再自己发 openSession 信号');
  assert.equal(index.includes('newLocalSessionId('), false, 'Index 不再引用 newLocalSessionId');
  assert.ok(store.includes("import { newLocalSessionId } from './SessionList'"), 'AppStore 引入造 id 的函数');
  assert.equal(count(store, 'newLocalSessionId(Date.now())'), 1, 'id 只在 AppStore.openLocalSession 里造');
});
