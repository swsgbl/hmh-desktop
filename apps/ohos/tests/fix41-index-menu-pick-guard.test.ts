// FIX-41 / LOC-3G 回归(监督者 2026-12-09 19:53–19:58 真机实测, 构建含 LOC-3F):
//   菜单信号串台 —— (1) 工具栏 ▾「添加工作区…」(系统选择器弹出, 选或取消都行); (2) 打开文件页右栏「工作区」
//   弹出菜单选任意工作区 → 工作区切换成功, 但系统文件夹选择器又被弹出来一次。hilog `[picker] modalPicker start`
//   两次, 都紧跟在 /api/workspaces/use 之后的 state 帧旁边。
// 根因: components/Menu.ets pick()/pickSub() 对所有 AppMenu 一视同仁: 写各自 signalKey 后统一 menuRev++;
//   pages/Index.ets onMenuPick() 盯 menuRev、读 menuReq, 没有归属判断 → 别的菜单(文件页 wsReq / 侧栏会话
//   ctxMenuReq / 侧栏工作区 wsSideReq / 侧栏筛选 sideMenuReq)每点一次, 就把 menuReq 里残留的上一次工具栏动作
//   重放一遍(ws:add → 再弹选择器; more:new → 凭空新建会话; settings / theme / lang:* / model:* / doc:* / ws:<id> 同理)。
//   Sidebar.onSideMenuPick 与 FilesPane.onMenuPick 都用「菜单开着」判归属, 只有 Index.onMenuPick 漏了。
// 修复: onMenuPick 开头调 toolbarMenuOwnsPick(ws, doc, model, more)(全关 → 直接返回); 处理后清 menuReq(第二道保险)。
//   不能用 anyMenuOpen(): 它把 sideCtxOpen / sideWsOpen 也算进去, 而那两个菜单用别的 signalKey。
// 结构用源码正则锁定; 界面验证(别处点菜单不再重放)由监督者在内核空闲时做。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const ets = (p: string) => readFileSync(join(here, '..', 'entry', 'src', 'main', 'ets', ...p.split('/')), 'utf8').replace(/\r\n/g, '\n')
const index = ets('pages/Index.ets')
const biz = ets('model/ToolbarBiz.ets')
const menu = ets('components/Menu.ets')

const onPick = index.match(/private onMenuPick\(\): void \{([\s\S]*?)\n  \}/)
const runReq = index.match(/private runMenuReq\(v: string\): void \{([\s\S]*?)\n  \}\n/)

test('LOC-3G ①: onMenuPick 开头调 toolbarMenuOwnsPick, 且在任何动作之前(读 menuReq / 关菜单 / 清空 / 分发都不能先于它)', () => {
  assert.ok(onPick, 'Index.onMenuPick body')
  const body = onPick![1]
  const guard = body.match(/if \(!toolbarMenuOwnsPick\(this\.wsMenuOpen, this\.docMenuOpen, this\.modelMenuOpen, this\.moreMenuOpen\)\) \{\s*return\s*\}/)
  assert.ok(guard, 'ownership guard: toolbarMenuOwnsPick(this.wsMenuOpen, this.docMenuOpen, this.modelMenuOpen, this.moreMenuOpen)')
  const before = body.slice(0, guard!.index)
  assert.doesNotMatch(before, /AppStorage\.(get|setOrCreate)\(|MenuOpen = false|runMenuReq\(/, 'nothing happens before the ownership guard')
  assert.match(before.trim(), /^\/?\*?[\s\S]*$/, 'only comments precede the guard')
  assert.doesNotMatch(before.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').trim(), /\S/, 'guard is the first statement (comments stripped)')
  // 四个开关按固定顺序传入(防参数错位: ws / doc / model / more)
  assert.equal((body.match(/toolbarMenuOwnsPick\(/g) || []).length, 1, 'exactly one ownership call')
})

test('LOC-3G ②: 归属判断用的是这四个 menuReq 菜单, 不是 anyMenuOpen()(后者含 sideCtxOpen / sideWsOpen, 走别的 signalKey)', () => {
  assert.doesNotMatch(onPick![1], /anyMenuOpen\(\)/, 'onMenuPick does not use anyMenuOpen()')
  assert.doesNotMatch(onPick![1], /sideCtxOpen|sideWsOpen/, 'onMenuPick does not consult the side menus')
  const any = index.match(/private anyMenuOpen\(\): boolean \{\s*return ([^\n]*)\n/)
  assert.ok(any, 'anyMenuOpen still exists (other callers rely on it)')
  assert.match(any![1], /sideCtxOpen \|\| this\.sideWsOpen/, 'anyMenuOpen keeps counting the side menus — hence unusable as the pick-owner test')
})

test('LOC-3G ③: 处理完自己的点击后清空 menuReq(Sidebar 的做法, 第二道保险), 且清空在分发之前', () => {
  const body = onPick![1]
  assert.match(body, /AppStorage\.setOrCreate\('menuReq', ''\)/, 'menuReq is cleared')
  const clearAt = body.indexOf("AppStorage.setOrCreate('menuReq', '')")
  const readAt = body.indexOf("AppStorage.get<string>('menuReq')")
  const runAt = body.indexOf('this.runMenuReq(v)')
  assert.ok(readAt > 0 && clearAt > readAt, 'value is read before it is cleared')
  assert.ok(runAt > clearAt, 'dispatch happens after the clear (so every path clears, incl. early returns in runMenuReq)')
  // 分发体里不再直接读 AppStorage 的 menuReq(只用形参 v)
  assert.ok(runReq, 'Index.runMenuReq(v) body')
  assert.doesNotMatch(runReq![1], /AppStorage\.(get|setOrCreate)(<string>)?\('menuReq'/, 'runMenuReq works on its parameter only')
  assert.match(runReq![1], /if \(v\.startsWith\('model:'\)\)/, 'runMenuReq starts with the model: branch (old body moved intact)')
  assert.match(runReq![1], /if \(v\.startsWith\('ws:'\)\)/, 'ws: branch intact')
  assert.match(runReq![1], /if \(v === 'more:new'\) \{\s*this\.newSessionLayer\(\)/, 'more:new branch intact')
})

test('LOC-3G ④: 归属后仍关闭四个工具栏菜单(原有行为不变)', () => {
  const body = onPick![1]
  for (const f of ['modelMenuOpen', 'moreMenuOpen', 'wsMenuOpen', 'docMenuOpen']) {
    assert.match(body, new RegExp(`this\\.${f} = false`), `${f} closed after an owned pick`)
  }
})

test('LOC-3G ⑤: toolbarMenuOwnsPick 定义在 model/ToolbarBiz.ets 且被 Index 引入(四个布尔取或, 恰好四个开关)', () => {
  const fn = biz.match(/export function toolbarMenuOwnsPick\(wsOpen: boolean, docOpen: boolean, modelOpen: boolean, moreOpen: boolean\): boolean \{([\s\S]*?)\n\}/)
  assert.ok(fn, 'ToolbarBiz.ets exports toolbarMenuOwnsPick')
  assert.match(fn![1], /return wsOpen \|\| docOpen \|\| modelOpen \|\| moreOpen/, 'OR of exactly the four toolbar menu flags')
  assert.doesNotMatch(fn![1], /sideCtx|sideWs|menuReq|AppStorage/, 'pure function: no side-menu flags, no AppStorage')
  assert.match(index, /import \{[^}]*\btoolbarMenuOwnsPick\b[^}]*\} from '\.\.\/model\/ToolbarBiz'/, 'Index imports toolbarMenuOwnsPick from model/ToolbarBiz')
  assert.doesNotMatch(index, /this\.toolbarMenuOwnsPick\(/, 'ArkTS: imported free function is called without this. (10505001)')
})

test('LOC-3G ⑥: 串台的前提仍在(Menu 对所有 AppMenu 统一 menuRev++)——所以归属判断不能删', () => {
  assert.match(menu, /@Prop signalKey: string = 'menuReq'/, 'AppMenu has a per-instance signalKey')
  const picks = menu.match(/AppStorage\.setOrCreate\(this\.signalKey, (?:m|child)\.id\)\s*\n\s*AppStorage\.setOrCreate\('menuRev', \(AppStorage\.get<number>\('menuRev'\) \?\? 0\) \+ 1\)/g)
  assert.ok(picks && picks.length >= 2, 'pick() and pickSub() both bump the shared menuRev regardless of signalKey')
  // 别的菜单确实用别的 signalKey 发信号: 这就是串台的来源
  for (const [file, key] of [['components/FilesPane.ets', 'wsReq'], ['pages/Sidebar.ets', 'ctxMenuReq'], ['pages/Sidebar.ets', 'sideMenuReq'], ['pages/Sidebar.ets', 'wsSideReq']] as const) {
    assert.ok(ets(file).includes(`'${key}'`), `${file} still signals via ${key}`)
  }
  // 工具栏四个菜单仍走 menuReq(本页拥有)
  assert.ok((index.match(/signalKey: 'menuReq'/g) || []).length >= 4, 'the four toolbar AppMenus use signalKey menuReq')
})
