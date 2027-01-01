// FIX-40 / LOC-3F 回归(监督者 2026-12-09 19:16–19:28 真机实测, 提交 7fdd629 的构建):
//   切换工作区后, 工作区菜单钮与内核 current 都变了, 文件页的文件列表却停在旧工作区目录(有时整块空白,
//   要点一下「上级」才出来)。三条路径都中: ①文件页自己的工作区菜单 ②工具栏 ▾「添加工作区…」选目录后自动切换
//   ③从别的页切到 hmh-desktop。
// 根因: FilesPane 的 @StorageProp('wsCurrent') 没挂 @Watch —— onWsCurrent() 写了(632f2dc 说明「reload on
//   wsCurrent change」)但从未被调用。Windows 基准 App.tsx: useWorkspace / switchWorkspace 成功后 setFsData(null),
//   effect(dockTab === 'files' && fsData === null && hostState === 'ready') → loadFs('')。
// 同值保护: Sidebar.refreshWs / FilesPane.refreshWs 每次刷新都写 wsCurrent, AppStorage 同值写入也可能触发 @Watch ——
//   onWsCurrent 先比上一次 id(wsSwitched), 没变就返回, 免得会话列表一刷新就把用户正在浏览的子目录拽回根目录。
// 结构用源码正则锁定; 界面核对(切工作区后列表回根)由监督者在内核空闲时做。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { wsSwitched } from './dock-files.ts'

const here = dirname(fileURLToPath(import.meta.url))
const ets = (p: string) => readFileSync(join(here, '..', 'entry', 'src', 'main', 'ets', ...p.split('/')), 'utf8').replace(/\r\n/g, '\n')
const pane = ets('components/FilesPane.ets')
const ark = ets('model/DockFiles.ets')

test('LOC-3F ①: wsCurrent 声明上挂着 @Watch(\'onWsCurrent\')(旧: 无 @Watch, 处理函数是死代码 → 切工作区后列表不重载)', () => {
  const decl = pane.match(/@StorageProp\('wsCurrent'\)([^\n]*)\n/);
  assert.ok(decl, '@StorageProp(\'wsCurrent\') declaration');
  assert.match(decl![1], /@Watch\('onWsCurrent'\)/, '@Watch is attached to the wsCurrent declaration');
  // 声明与处理函数在同一行(防回退成「写在下一行 / 另一个属性上」)
  assert.match(pane, /@StorageProp\('wsCurrent'\) @Watch\('onWsCurrent'\) wsCurrent: string = ''/, 'exact decorator line');
  assert.match(pane, /private onWsCurrent\(\): void \{/, 'handler method exists');
  // 整个文件里 wsCurrent 只声明一次(不存在第二个没挂 @Watch 的同名 @StorageProp)
  assert.equal((pane.match(/@StorageProp\('wsCurrent'\)/g) || []).length, 1, 'exactly one wsCurrent prop');
});

test('LOC-3F ②: onWsCurrent 先比上一次 id, 没变直接返回(同值重写不冲掉正在浏览的子目录); 变了才置空并重载', () => {
  const m = pane.match(/private onWsCurrent\(\): void \{([\s\S]*?)\n  \}/);
  assert.ok(m, 'onWsCurrent body');
  const body = m![1];
  const guard = body.match(/if \(!wsSwitched\(this\.lastWsId, this\.wsCurrent\)\) \{\s*return\s*\}/);
  assert.ok(guard, 'same-id guard uses wsSwitched(lastWsId, wsCurrent)');
  // 守卫必须在任何状态写入之前: return 之前不能出现 fsData / fsPath / preview / ensureLoaded / loadFs
  const beforeGuard = body.slice(0, guard!.index);
  assert.doesNotMatch(beforeGuard, /this\.(fsData|fsPath|preview|lastWsId)\s*=|ensureLoaded\(|loadFs\(/, 'nothing is reset before the guard');
  const afterGuard = body.slice(guard!.index + guard![0].length);
  assert.match(afterGuard, /this\.lastWsId = this\.wsCurrent/, 'remember the new id');
  assert.match(afterGuard, /this\.fsData = null/, 'fsData cleared (Windows setFsData(null))');
  assert.match(afterGuard, /this\.fsPath = ''/, 'breadcrumb reset to root');
  assert.match(afterGuard, /this\.preview = null/, 'preview closed');
  assert.match(afterGuard, /this\.ensureLoaded\(\)/, 'reload via ensureLoaded');
});

test('LOC-3F ③: 重载条件与 Windows 一致 —— host 没就绪不发请求(ensureLoaded 首行守卫), 就绪后从工作区根开始由 onHostReady 补', () => {
  assert.match(pane, /private onHostReady\(\): void \{\s*this\.ensureLoaded\(\)\s*\}/, 'onHostReady → ensureLoaded');
  const ens = pane.match(/ensureLoaded\(\): void \{([\s\S]*?)\n  \}/);
  assert.ok(ens, 'ensureLoaded body');
  assert.match(ens![1], /^\s*if \(!this\.hostReady\) \{\s*return\s*\}/, 'ensureLoaded bails out when host is not ready (first statement)');
  assert.match(ens![1], /if \(this\.fsData === null\) \{\s*this\.loadFs\(this\.wsRootPath\(\)\)/, 'fsData null → loadFs(当前工作区的根; POL2 2027-01-01 起不再列文件系统根)');
  // onWsCurrent 里不直接发 loadFs(''), 一律走 ensureLoaded 的 host 守卫
  const onWs = pane.match(/private onWsCurrent\(\): void \{([\s\S]*?)\n  \}/)![1];
  assert.doesNotMatch(onWs, /loadFs\(|getJson\(/, 'no direct request in onWsCurrent');
});

test('LOC-3F ④: 上一次的 id 在 aboutToAppear 初始化, 且 wsSwitched 从 model/DockFiles 导入(@Watch 不带旧值, 自己记)', () => {
  assert.match(pane, /private lastWsId: string = ''/, 'lastWsId field');
  assert.match(pane, /aboutToAppear\(\): void \{\s*this\.lastWsId = this\.wsCurrent\s*this\.ensureLoaded\(\)\s*\}/, 'aboutToAppear seeds lastWsId');
  assert.match(pane, /import \{[^}]*\bwsSwitched\b[^}]*\} from '\.\.\/model\/DockFiles'/, 'wsSwitched imported from model/DockFiles');
});

test('LOC-3F ⑤: wsSwitched 纯函数 = 严格不等(空串 / 同值 false; 不同值 true), ArkTS 版与 TS 镜像同构', () => {
  assert.match(ark, /export function wsSwitched\(prevId: string, nextId: string\): boolean \{\s*return prevId !== nextId\s*\}/, 'model/DockFiles.ets wsSwitched');
  const mirror = readFileSync(join(here, 'dock-files.ts'), 'utf8');
  assert.match(mirror, /export function wsSwitched\(prevId: string, nextId: string\): boolean \{\s*return prevId !== nextId;?\s*\}/, 'tests/dock-files.ts wsSwitched');
  assert.equal(wsSwitched('', ''), false);
  assert.equal(wsSwitched('ws-a', 'ws-a'), false);
  assert.equal(wsSwitched('ws-a', 'ws-b'), true);
});
