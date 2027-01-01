// FIX-43 / LOC-3I 回归(监督者 2026-12-09 20:21–20:31 真机实测, 含 LOC-3F/G/H 的构建):
//   (1)「新建会话」→ 发一条消息 → 等任务完成(侧栏有「新会话」行, 分组 = 当前工作区);(2) 点侧栏另一个会话。
//   结果: 刚才那个会话从侧栏整行消失, 哪个分组里都没有;冷启动后才回来(分组 loc3f-picked, 标题 = 消息开头)。
//   内核侧一直在(GET /api/sessions?limit=50 第一项就是它)→ 不是会话丢了, 是侧栏列表里没有它。
// 根因: 「新会话」行是渲染期合成的 —— Sidebar.buildRows() 末尾 withLocalPlaceholder(rows, activeId, …) 只在 activeId 以
//   'web-' 开头且不在 this.sessions 里时临时加一行。activeId 一换这行就没了; 而 this.sessions 是上一次 refresh()
//   拉回来的, 那时这个会话还不存在(列表刷新的触发点只有 aboutToAppear / host 状态变化 / 重命名等操作之后 / doUseWs)。
// Windows 基准(apps/desktop/renderer/src/App.tsx L538-540 newSession, 只读):
//   const id = newLocalSessionId(Date.now()); …
//   setSessions((prev) => [{ id, title: L.sidebar.newSessionTitle, task: '', outcome: '', turns: 0, toolUses: 0,
//                             updatedAt: new Date().toISOString(), cwd: workspaces?.items.find((w) => w.id === workspaces.current)?.path ?? '' }, ...prev]);
//   → 新会话行是**插进 sessions 状态数组**的, 切走以后还在, 下一次整表刷新时被服务端那一行自然取代。
// 修复: model/SessionList.ets 加纯函数 withNewSessionRow(rows, id, title, cwd, nowIso)(已有同 id → 原样返回);
//   Sidebar.onActiveChanged 里 activeId 以 'web-' 开头时调用(所有 'web-' id 都出自 Index.newSessionLayer → @Watch 是必经入口)。
// 不动: 列表刷新时机(Windows 也只在 host 就绪时整表刷新)、withLocalPlaceholder 的现有行为。
// 结构用源码正则锁定; 行为(切走后行还在 / 冷启动前后一致)由监督者在内核空闲时做界面核对。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const ets = (p: string) => readFileSync(join(here, '..', 'entry', 'src', 'main', 'ets', ...p.split('/')), 'utf8').replace(/\r\n/g, '\n')
const sidebar = ets('pages/Sidebar.ets')
const model = ets('model/SessionList.ets')
const index = ets('pages/Index.ets')
const store = ets('model/AppStore.ets')

/** onActiveChanged 方法体: 从签名到下一个方法/字段的文档注释之前的那个 "  }" */
const onActiveChanged = sidebar.match(/\n  private onActiveChanged\(\): void \{\n([\s\S]*?)\n  \}\n/)

test('LOC-3I ①: SessionList.ets 里有 withNewSessionRow 的定义, 签名 = (rows: SessionInfo[], id, title, cwd, nowIso): SessionInfo[]', () => {
  const def = model.match(/export function withNewSessionRow\(([^)]*)\): SessionInfo\[\] \{/)
  assert.ok(def, 'export function withNewSessionRow(…): SessionInfo[] {')
  assert.equal(def![1], 'rows: SessionInfo[], id: string, title: string, cwd: string, nowIso: string', 'signature')
  // 操作的是服务端会话形状(Sidebar.@State sessions 就是 SessionInfo[]), 不是分组用的 SessionRow
  assert.match(model, /import \{ SessionInfo \} from '\.\/Types'/, 'SessionInfo imported from ./Types')
});

test('LOC-3I ②: Sidebar.onActiveChanged 里调用了 withNewSessionRow, 且写回 this.sessions(不只是发标题信号)', () => {
  assert.ok(onActiveChanged, 'private onActiveChanged(): void { … } found in Sidebar')
  const body = onActiveChanged![1]
  assert.match(body, /this\.sessions = withNewSessionRow\(/, 'this.sessions = withNewSessionRow(…)')
  // 旧实现只有 publishTitle() —— 回退成那样就整行消失
  assert.doesNotMatch(body.replace(/this\.sessions = withNewSessionRow\([\s\S]*?\)\n/, ''), /withNewSessionRow/, 'exactly one call');
  assert.match(body, /this\.publishTitle\(\)/, 'still publishes title / count afterwards');
  // 实参: activeId / 「新会话」文案 / 当前工作区路径 / 当前时间 —— 与占位行 buildRows() 的实参同一套
  const call = body.match(/this\.sessions = withNewSessionRow\(([^;]*)\)\n/)
  assert.ok(call, 'call expression')
  assert.match(call![1], /^this\.sessions, this\.activeId, this\.L\('side\.newTitle'\), this\.currentWsPath\(\), new Date\(\)\.toISOString\(\)$/, 'args: sessions, activeId, newTitle, currentWsPath, nowIso')
  // 没有过滤/搜索/折叠等中间步骤: 写回的就是状态数组本身
  assert.doesNotMatch(body, /buildRows|withLocalPlaceholder|applyFilter/, 'does not write the view rows into the state array');
});

test('LOC-3I ③: 只在 activeId 以 web- 开头时插入(服务端 id 切换不往列表里塞行); \'\'.startsWith 在本平台安全', () => {
  const body = onActiveChanged![1]
  const guard = body.match(/if \((.*?)\.startsWith\('web-'\)\) \{\n\s*this\.sessions = withNewSessionRow\(/)
  assert.ok(guard, "if (….startsWith('web-')) { this.sessions = withNewSessionRow(…)")
  assert.equal(guard![1], 'this.activeId', 'guard reads this.activeId')
  // publishTitle() 在守卫之外(activeId 为空 / 服务端 id 时照常发标题)
  const lines = body.split('\n').map((l) => l.trim())
  const closeIdx = lines.indexOf('}')
  assert.ok(closeIdx > 0 && closeIdx < lines.length - 1, 'guard block closes before the last statement')
  assert.equal(lines[lines.length - 1], 'this.publishTitle()')
  assert.equal(lines[0], "if (this.activeId.startsWith('web-')) {")
});

test('LOC-3I ④: import 齐全(不是拼错的名字 / 不是未导入的符号); currentWsPath 与「新会话」文案存在', () => {
  assert.match(sidebar, /import \{[^}]*\bwithNewSessionRow\b[^}]*\} from '\.\.\/model\/SessionList'/, 'Sidebar imports withNewSessionRow from ../model/SessionList')
  assert.equal((sidebar.match(/withNewSessionRow/g) || []).length, 2, 'exactly import + one call site in Sidebar')
  assert.match(sidebar, /private currentWsPath\(\): string \{/, 'currentWsPath() exists (cwd = current workspace path, Windows newSession L540)')
  assert.match(sidebar, /this\.L\('side\.newTitle'\)/, "side.newTitle label used")
  // 所有 'web-' id 都经 Index.activeId(「新建会话」钮直接赋值; POL1d 起空状态下发送 = store.openLocalSession 发信号 → onSessionOpened)
  //   → activeId 的 @Watch 仍是新建会话的必经入口
  // POL1d(2027-01-01): the id is made in store.openLocalSession - shared with "send from the empty state", so the session the
  // text goes into and the one the UI selects are the same; Index adopts what it returns
  assert.match(index, /private newSessionLayer\(\): void \{\n\s*(?:\/\/[^\n]*\n\s*)*this\.activeId = this\.store\.openLocalSession\(\)/, 'Index.newSessionLayer sets activeId to the id openLocalSession returns')
  assert.match(store, /openLocalSession\(\): string \{\n\s*const id = newLocalSessionId\(Date\.now\(\)\)\n\s*this\.startSse\(id\)/, 'store.openLocalSession makes a fresh web- id and opens its stream')
  assert.match(sidebar, /@Link @Watch\('onActiveChanged'\) activeId: string/, '@Watch is attached to activeId')
});

test('LOC-3I ⑤: 防扩大范围 —— withLocalPlaceholder 原行为与列表刷新时机未动', () => {
  // 渲染期占位照旧(已有同 id → 原样返回;非 web- → 原样返回)
  const ph = model.match(/export function withLocalPlaceholder\([\s\S]*?\n\}\n/)
  assert.ok(ph, 'withLocalPlaceholder body')
  assert.match(ph![0], /if \(!activeId\.startsWith\('web-'\)\) \{ return rows \}/)
  assert.match(ph![0], /if \(rows\[i\]\.id === activeId\) \{ return rows \}/)
  // buildRows() 末尾仍过一遍占位(插进状态数组后同 id 已在 → 不会重复加行)
  // LOC-F3v: 名字多走一层改名的覆盖表(this.store.renameTitle(...)), 其余原样
  assert.match(sidebar, /rows = withLocalPlaceholder\(rows, this\.activeId \?\? '', this\.store\.renameTitle\(this\.activeId \?\? '', this\.L\('side\.newTitle'\)\), this\.currentWsPath\(\), new Date\(\)\.toISOString\(\)\)/, 'buildRows placeholder call unchanged (LOC-F3v: title through the rename overlay)')
  // withNewSessionRow 自己: 已有同 id → 原样返回(服务端回流后 / 同值重写不重复)
  const def = model.match(/export function withNewSessionRow\([\s\S]*?\n\}\n/)
  assert.ok(def, 'withNewSessionRow body')
  assert.match(def![0], /if \(rows\[i\]\.id === id\) \{ return rows \}/, 'same id → returns input unchanged')
  assert.match(def![0], /const out: SessionInfo\[\] = \[r\]/, 'inserts at the front')
  // 列表刷新触发点没加新的: onActiveChanged 里不调 refresh()
  assert.doesNotMatch(onActiveChanged![1], /this\.refresh\(\)/, 'onActiveChanged does not trigger a list refresh')
  assert.match(sidebar, /this\.store\.api\(\)\.getJson<Object>\('\/api\/sessions\?limit=50'\)/, 'refresh() endpoint unchanged');
});
