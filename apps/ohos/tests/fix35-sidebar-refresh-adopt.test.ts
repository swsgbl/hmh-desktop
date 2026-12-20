// FIX-35 回归: 侧栏「网络不可达」红字条残留(FIX-33 审查出) —— refresh 并发无序号, 旧请求晚到的失败写回 errMsg。
// 行为用 tests/refresh-adopt.ts(与 model/Guards.ets adoptRefresh / adoptAppend / adoptStaleError 同构);
// 结构用源码正则锁 Sidebar.ets 的 refresh / loadMore 真的按序号 + 模式比对采用结果。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { adoptRefresh, adoptAppend, adoptStaleError } from './refresh-adopt.ts'

const here = dirname(fileURLToPath(import.meta.url))
const ets = (p: string) => readFileSync(join(here, '..', 'entry', 'src', 'main', 'ets', ...p.split('/')), 'utf8')

// ---------- 行为 ----------

test('FIX-35: 旧请求晚到失败, 不写错误 —— refresh#1(坏地址)失败时 refresh#2 已成功: #1 的 catch 不采用', () => {
  // #1 领号 1, #2 领号 2; #2 成功采用(写列表); #1 晚到失败 → cur 已是 2 → 丢弃
  assert.equal(adoptRefresh(2, 2, false, false), true, '#2 成功采用')
  assert.equal(adoptRefresh(1, 2, false, false), false, '#1 晚到失败不采用(不写 errMsg)')
})

test('FIX-35: 旧请求晚到成功, 不覆盖列表 —— #1 领号后 #2 已领号并写好列表, #1 再回来也丢弃', () => {
  assert.equal(adoptRefresh(2, 2, false, false), true, '#2 采用')
  assert.equal(adoptRefresh(1, 2, false, false), false, '#1 晚到成功不覆盖 #2 写的列表')
})

test('FIX-35: 最新一次请求真失败 → 采用失败, 红字条照常显示', () => {
  assert.equal(adoptRefresh(3, 3, false, false), true)
})

test('FIX-35: 请求发出后进出演示模式 → 成功和失败都丢弃(FIX-14 行为保留)', () => {
  assert.equal(adoptRefresh(1, 1, false, true), false, '真实→演示, 成功丢弃')
  assert.equal(adoptRefresh(1, 1, true, false), false, '演示→真实, 失败也丢弃(同一个判定)')
})

test('FIX-35: 模式没变且最新 → 采用; 模式变了但序号也旧 → 仍丢弃', () => {
  assert.equal(adoptRefresh(5, 5, true, true), true)
  assert.equal(adoptRefresh(4, 5, true, false), false)
})

test('FIX-35: loadMore 失败留下的 errMsg 在之后的成功刷新里被清掉(模拟器: 刷新开头清 + 失败只在最新时写)', async () => {
  // 迷你模拟 Sidebar 的状态机(与 Sidebar.ets 同逻辑): errMsg 只在采用时写
  let seq = 0
  let errMsg = ''
  let sessions: string[] = []
  const refresh = async (fail: boolean, after?: () => void) => {
    const my = ++seq
    const demo0 = false
    errMsg = ''            // 开头清
    // await ...
    after?.()
    if (!adoptRefresh(my, seq, demo0, false)) return
    if (fail) { errMsg = 'unreachable' } else { sessions = ['a'] }
  }
  const loadMore = async (fail: boolean) => {
    const my = seq
    if (!adoptAppend(my, seq, false, false)) return
    if (fail) { errMsg = 'unreachable-more' }
  }
  // ① loadMore 失败写提示
  await loadMore(true)
  assert.equal(errMsg, 'unreachable-more')
  // ② 之后成功刷新 → 清掉
  await refresh(false)
  assert.equal(errMsg, '')
  assert.deepEqual(sessions, ['a'])
  // ③ 真失败照常显示
  await refresh(true)
  assert.equal(errMsg, 'unreachable')
})

test('FIX-35: loadMore 期间发生新刷新 → 追加丢弃(不把旧 cursor 的数据接到新列表上)', () => {
  assert.equal(adoptAppend(1, 1, false, false), true, '期间没新刷新 → 追加')
  assert.equal(adoptAppend(1, 2, false, false), false, '期间有新刷新 → 丢弃')
  assert.equal(adoptAppend(1, 1, false, true), false, '期间模式变 → 丢弃')
})

test('FIX-35: loadMore / doUseWs 的失败提示: 期间有新刷新 → 丢弃(新刷新负责)', () => {
  assert.equal(adoptStaleError(1, 1), true)
  assert.equal(adoptStaleError(1, 2), false)
})

test('FIX-35: 完整时序复现 —— #1 慢失败 / #2 快成功: 最终无红字、列表到位', () => {
  let seq = 0
  let errMsg = ''
  let list: string[] = []
  const settle = (my: number, fail: boolean, listIn: string[]) => {
    if (!adoptRefresh(my, seq, false, false)) return
    if (fail) errMsg = 'unreachable'; else { list = listIn; errMsg = '' }
  }
  const p1 = ++seq   // aboutToAppear, 坏地址
  const p2 = ++seq   // hostState ready, 好地址
  settle(p2, false, ['s1', 's2', 's3'])
  settle(p1, true, [])
  assert.equal(errMsg, '', '旧请求晚到失败不写')
  assert.deepEqual(list, ['s1', 's2', 's3'], '列表不被覆盖')
})

// ---------- 结构(Sidebar.ets 源码锁) ----------

test('FIX-35: Sidebar.refresh 领序号 + 模式比对, 成功 / 失败 / loading 都只在采用时写', () => {
  const sb = ets('pages/Sidebar.ets')
  assert.match(sb, /private refreshSeq: number = 0/, 'seq field')
  assert.match(sb, /import \{[^}]*adoptRefresh[^}]*\} from '\.\.\/model\/Guards'/, 'import adoptRefresh')
  const m = sb.match(/private async refresh\(\): Promise<void> \{[\s\S]*?\n  \}\s*\n\s*\n  private async refreshWs/)
  assert.ok(m, 'refresh block')
  const r = m[0]
  assert.match(r, /const my = \+\+this\.refreshSeq/, 'seq taken at start')
  assert.match(r, /if \(!adoptRefresh\(my, this\.refreshSeq, demoAtStart, this\.store\.isDemo\(\)\)\) \{[\s\S]*?return/, 'stale → return before writing')
  assert.match(r, /this\.sessions = withRenameTitles\(g\.sessions, this\.store\.renameTitlesFor\(g\.sessions\)\)/, 'writes sessions(LOC-F3v2: 拿到列表先对账, 对上的那一行标题换成待补存的名字)')
  assert.match(r, /catch \(e\) \{[\s\S]*?if \(adoptRefresh\(my, this\.refreshSeq, demoAtStart, this\.store\.isDemo\(\)\)\) \{\s*this\.errMsg = this\.errText\(e\)/, 'catch writes errMsg only if adopted')
  assert.match(r, /if \(adoptRefresh\(my, this\.refreshSeq, demoAtStart, this\.store\.isDemo\(\)\)\) \{\s*this\.loading = false/, 'loading cleared only if adopted')
})

test('FIX-35: Sidebar.loadMore 不领新号, 追加与失败都按序号 + 模式比对', () => {
  const sb = ets('pages/Sidebar.ets')
  const m = sb.match(/private async loadMore\(\): Promise<void> \{[\s\S]*?\n  \}\s*\n\s*\n  private errText/)
  assert.ok(m, 'loadMore block')
  const r = m[0]
  assert.match(r, /const my = this\.refreshSeq/, 'uses current refresh seq (no new seq)')
  assert.match(r, /if \(!adoptAppend\(my, this\.refreshSeq, demoAtStart, this\.store\.isDemo\(\)\)\) \{[\s\S]*?return[\s\S]*?this\.sessions = merged/, 'append only if adopted')
  assert.match(r, /catch \(e\) \{\s*if \(adoptStaleError\(my, this\.refreshSeq\)\) \{\s*this\.errMsg = this\.errText\(e\)/, 'loadMore error only if no newer refresh')
})
