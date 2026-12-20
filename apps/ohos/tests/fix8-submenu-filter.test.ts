// FIX-8 ④⑤ 回归:
//  ④ Menu 子菜单翻左 = 负偏移 → 由宿主用绝对 position 渲染(Menu subHostKey 发布, Index 同层画)。FIX-9 更正: 根因不是「Stack 不渲染负偏移」(12-04 的浅/深两图里负偏移子菜单是渲染出来的), 而是 FIX-7 之后的某个状态下不再渲染, 原因未查明; 宿主渲染的改法实测有效。
//  ⑤ Sidebar 菜单分发必须按「哪个菜单开着」归属, 且处理后清对应 AppStorage key(旧实现 ctxMenuReq 永不清空 → 过滤菜单被吞);
//     过滤钮 LucideIcon.color 不得折进三元(普通成员不刷新) → 条件渲染。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const rd = (...p: string[]) => readFileSync(join(here, '..', 'entry', 'src', 'main', 'ets', ...p), 'utf8').replace(/\r\n/g, '\n')
const menu = rd('components', 'Menu.ets')
const index = rd('pages', 'Index.ets')
const sidebar = rd('pages', 'Sidebar.ets')

test('Menu: in-Stack submenu render is gated on subHostKey === "" (host renders when key set)', () => {
  assert.ok(/@Prop subHostKey: string = ''/.test(menu), 'subHostKey prop')
  assert.ok(/if \(this\.subId !== '' && this\.subHostKey === ''\) \{/.test(menu), 'Stack submenu must be skipped when host key set')
  assert.ok(/this\.publishSub\(id, y\)/.test(menu) && /this\.publishSub\('', 0\)/.test(menu), 'publish on open and close')
})

test('Index: ⋯ menu passes subHostKey and renders the submenu at absolute x (parent left edge - 6 - menuW)', () => {
  const more = index.match(/moreItems\(\),[\s\S]*?subHostKey: 'moreSub'/)
  assert.ok(more, '⋯ AppMenu must pass subHostKey: moreSub')
  assert.ok(/@StorageLink\('moreSubId'\)/.test(index) && /@StorageLink\('moreSubY'\)/.test(index), 'Index subscribes to moreSubId/Y')
  assert.ok(/AppMenu\(\{ items: this\.moreSubItems\(\)[\s\S]*?\.position\(\{ x: this\.winW - 428, y: Metrics\.toolbarH \+ 4 \+ this\.moreSubY - Metrics\.menuPad \}\)/.test(index), 'submenu drawn at winW-428 (1058-6-200 at 1280)')
  assert.ok(/private moreSubItems\(\): MenuItem\[\] \{[\s\S]*?this\.moreItems\(\)\[i\]\.children/.test(index), 'moreSubItems returns the hovered item children')
  // closeMenus clears submenu
  const cm = index.match(/private closeMenus\(\): void \{[\s\S]*?\n  \}/)
  assert.ok(cm && /this\.moreSubId = ''/.test(cm[0]), 'closeMenus clears moreSubId')
})

test('Sidebar: menu pick dispatches by open menu, not by leftover AppStorage values', () => {
  const fn = sidebar.match(/private onSideMenuPick\(\): void \{[\s\S]*?\n  \}/)
  assert.ok(fn, 'onSideMenuPick exists')
  const body = fn![0]
  const iFilter = body.indexOf('if (this.filterMenuOpen)')
  const iCtx = body.indexOf("if (this.ctxForId !== '')")
  assert.ok(iFilter > 0 && iCtx > iFilter, 'filter branch first, then ctx branch, both gated on open state')
  assert.ok(!/const ctx = AppStorage\.get<string>\('ctxMenuReq'\) \?\? ''\n\s+\/\/ v7 O3-3/.test(body), 'must not read ctx before deciding which menu is open (old bug)')
  assert.ok(/AppStorage\.setOrCreate\('sideMenuReq', ''\)/.test(body), 'consumed sideMenuReq cleared')
  assert.ok(/AppStorage\.setOrCreate\('ctxMenuReq', ''\)/.test(body), 'consumed ctxMenuReq cleared (was never cleared → filter menu dead after any right-click pick)')
})

test('Sidebar: filter icon color is a conditional render (LucideIcon.color is a plain member, never re-pushed)', () => {
  assert.ok(!/LucideIcon\(\{ name: 'list-filter'[^\n]*this\.filter === 'all' \?/.test(sidebar), 'do not fold filter into LucideIcon.color')
  assert.ok(/if \(this\.filter === 'all'\) \{\s*\n\s*LucideIcon\(\{ name: 'list-filter', side: 16, color: this\.tc\(Th\.c\.label2\) \}\)\s*\n\s*\} else \{\s*\n\s*LucideIcon\(\{ name: 'list-filter', side: 16, color: this\.tc\(Th\.c\.accent\) \}\)/.test(sidebar), 'two-branch render: grey when all, accent otherwise')
})
