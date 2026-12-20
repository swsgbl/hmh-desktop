// LOC-3J 回归: 输入区「+」菜单从 Composer 输入卡内部挪到 Index 根层渲染(照 FIX-12(②) 侧栏会话行菜单的先例)。
//  改前: 菜单画在 Composer 的 Stack 里(.position({x:11,y:-53}).zIndex(200) 只在输入区内部比层级), 页面透明遮罩(zIndex 150)
//  与其它菜单(200)都盖在它上面, 且 Index 的浮层体系里没有它 → 点外面不关、Esc 不关、与 ▾ 菜单 / 命令面板同屏两个菜单。
//  改后: 与其它菜单同一机制 —— anyMenuOpen(遮罩) / syncLayers(Esc 层栈) / closeLayer / closeMenus / closeAllLayers(Ctrl+N / Ctrl+B / Ctrl+I / Ctrl+F 等动作前)。
//  Ctrl+K / Ctrl+/ 打开面板时不关菜单: 面板开在菜单上面, 第一次 Esc 先关面板、第二次才关菜单(见 (b2))。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const ets = join(here, '..', 'entry', 'src', 'main', 'ets')
const read = (p: string): string => readFileSync(join(ets, p), 'utf8').replace(/\r\n/g, '\n')
const index = read('pages/Index.ets')
const composer = read('components/Composer.ets')
const composerMenu = read('components/ComposerMenu.ets')

/** 取 private foo(): T { … } 的方法体(到行首两格的闭括号为止) */
function body(src: string, sig: string): string {
  const m = src.match(new RegExp(sig.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\\s\\S]*?\\n  \\}'))
  assert.ok(m, `${sig} exists`)
  return m![0]
}

test('(a) Index.anyMenuOpen includes the composer "+" menu state (→ transparent mask appears, outside click closes it)', () => {
  const fn = body(index, 'private anyMenuOpen(): boolean {')
  assert.ok(/this\.composerMenuOpen/.test(fn), 'anyMenuOpen reads composerMenuOpen')
  // 遮罩由 anyMenuOpen 驱动
  const build = index.match(/if \(this\.anyMenuOpen\(\)\) \{[\s\S]*?\.zIndex\(150\)[\s\S]*?this\.closeMenus\(\)/)
  assert.ok(build, 'transparent mask (zIndex 150) is gated on anyMenuOpen and closes via closeMenus')
})

test('(b) Index.syncLayers pushes composerMenu while open (after toolbar menus, before settings); closeLayer has a branch; closeMenus closes it', () => {
  const sync = body(index, 'private syncLayers(): void {')
  const iMore = sync.indexOf("want.push('moreSub')")
  const iComposer = sync.indexOf("if (this.composerMenuOpen) { want.push('composerMenu') }")
  const iSettings = sync.indexOf("want.push('settings')")
  assert.ok(iComposer > 0, 'syncLayers pushes composerMenu gated on composerMenuOpen')
  assert.ok(iMore > 0 && iComposer > iMore, 'composerMenu stacked after the toolbar menus / submenu')
  assert.ok(iSettings > iComposer, 'composerMenu stacked before settings')
  const close = body(index, 'private closeLayer(id: string): void {')
  assert.ok(/else if \(id === 'composerMenu'\) \{ this\.composerMenuOpen = false \}/.test(close), 'closeLayer closes composerMenu')
  const all = body(index, 'private closeMenus(): void {')
  assert.ok(/this\.composerMenuOpen = false/.test(all), 'closeMenus closes the composer menu too')
  // Esc / Ctrl+N / Ctrl+B / Ctrl+I / Ctrl+F 不另写: 走现成的 closeTopLayer(Esc 先关最上层)/ closeAllLayers(动作前关全部浮层)。
  //   Ctrl+K / Ctrl+/ 开面板不走 closeAllLayers、不关菜单 —— 层序见 (b2)。
  const key = body(index, 'private onRootKey(e: KeyEvent): boolean {')
  assert.ok(/this\.closeTopLayer\(\)/.test(key) && /this\.closeAllLayers\(\)/.test(key), 'Esc and Ctrl+shortcuts reuse the layer stack')
})

test('(b2) Ctrl+K keeps the menu under the palette (Windows openCmdk only closes settings / shortcuts): cmdk stacks AFTER composerMenu, so the first Esc closes the palette and the second closes the menu', () => {
  const sync = body(index, 'private syncLayers(): void {')
  const iComposer = sync.indexOf("want.push('composerMenu')")
  const iCmdk = sync.indexOf("want.push('cmdk')")
  const iShortcuts = sync.indexOf("want.push('shortcuts')")
  assert.ok(iComposer > 0 && iCmdk > iComposer, 'cmdk is stacked after composerMenu → popped first by closeTopLayer')
  assert.ok(iShortcuts > iComposer, 'shortcuts is stacked after composerMenu → popped first by closeTopLayer')
  // openCmdk / openShortcuts 保持原样(只关设置页和彼此), 不关菜单
  const cmdk = body(index, 'private openCmdk(): void {')
  const sc = body(index, 'private openShortcuts(): void {')
  assert.ok(!/closeMenus\(\)|closeAllLayers\(\)/.test(cmdk), 'openCmdk does NOT close menus')
  assert.ok(!/closeMenus\(\)|closeAllLayers\(\)/.test(sc), 'openShortcuts does NOT close menus')
})

test('(c) .id(\'p-menu-composer\') lives on an Index root-layer node with .zIndex(200); Composer.ets no longer draws it', () => {
  // Index 根层: ComposerMenu({...}) 之后挂 .position + .zIndex(200)
  const root = index.match(/if \(this\.composerMenuOpen\) \{\s*\n\s*ComposerMenu\(\{[\s\S]*?\}\)\s*\n\s*\.position\(\{ x: this\.composerMenuX, y: this\.composerMenuY \}\)\s*\n\s*\.zIndex\(200\)/)
  assert.ok(root, 'Index renders ComposerMenu at the root layer with .position(...).zIndex(200)')
  assert.ok(!/\.id\('p-menu-composer'\)/.test(index), 'Index itself does not carry the id (it is on ComposerMenu\'s outer container)')
  assert.ok(/\.id\('p-menu-composer'\)/.test(composerMenu), 'ComposerMenu outer container carries p-menu-composer')
  assert.ok(!/\.id\('p-menu-composer'\)/.test(composer), 'Composer.ets no longer draws the menu inside the input card')
  assert.ok(!/\.position\(\{ x: 11, y: -53 \}\)/.test(composer), 'the old in-card position is gone')
  // Composer 与 Index 共用同一份开合状态
  assert.ok(/@StorageLink\('composerMenuOpen'\) menuOpen: boolean/.test(composer), 'Composer reads/writes AppStorage composerMenuOpen')
  assert.ok(/@StorageLink\('composerMenuOpen'\) composerMenuOpen: boolean/.test(index), 'Index reads/writes AppStorage composerMenuOpen')
})

test('(d) the "+" button takes its position via TipAnchor.byId(\'tip-composer-add\') and hands it to Index through AppStorage', () => {
  const toggle = body(composer, 'private toggleMenu(): void {')
  assert.ok(/TipAnchor\.byId\('tip-composer-add'\)/.test(toggle), 'toggleMenu uses TipAnchor.byId (same source as the Tooltip host)')
  // windowOffset 的原点 = 窗口顶(含系统标题栏); Index 根层 .position 相对内容区根 p-root → 减去 p-root 的窗口内偏移(不写死标题栏高)
  assert.ok(/TipAnchor\.byId\('p-root'\)/.test(toggle), 'p-root offset read (title bar height is not hard-coded)')
  assert.ok(/AppStorage\.setOrCreate\('composerMenuX', a\.x - offX\)/.test(toggle), 'menu left = button left (minus root offset)')
  assert.ok(/AppStorage\.setOrCreate\('composerMenuY', a\.y - MENU_GAP - MENU_H - offY\)/.test(toggle), 'menu top = button top - 6 - 76 (minus root offset)')
  assert.ok(/AppStorage\.setOrCreate\('composerMenuOpen', true\)/.test(toggle), 'opens via AppStorage')
  assert.ok(/if \(this\.menuOpen\) \{\s*\n\s*AppStorage\.setOrCreate\('composerMenuOpen', false\)/.test(toggle), 'clicking + while open closes it')
  assert.ok(/const MENU_H: number = 76/.test(composer) && /const MENU_GAP: number = 6/.test(composer), 'menu height 76 / gap 6 unchanged')
})

test('pick round-trip: Index ComposerMenu.onPick → composerMenuPick + composerMenuRev → Composer original callbacks (close first, then run)', () => {
  assert.ok(/onPick: \(id: string\) => \{[\s\S]*?this\.composerMenuOpen = false[\s\S]*?AppStorage\.setOrCreate\('composerMenuPick', id\)[\s\S]*?AppStorage\.setOrCreate\('composerMenuRev', \(AppStorage\.get<number>\('composerMenuRev'\) \?\? 0\) \+ 1\)/.test(index), 'Index closes then publishes signal + counter')
  const pick = body(composer, 'private onMenuPick(): void {')
  const iClose = pick.indexOf("AppStorage.setOrCreate('composerMenuOpen', false)")
  assert.ok(iClose > 0 && pick.indexOf('this.onToggleAt()') > iClose && pick.indexOf('this.onUpload()') > iClose && pick.indexOf('this.onFolder()') > iClose, 'Composer closes first, then calls the original callbacks')
  // 信号在回调里用 AppStorage.get 读(不声明成 @StorageProp)
  assert.ok(/const id = AppStorage\.get<string>\('composerMenuPick'\) \?\? ''/.test(pick), 'Composer reads the pick signal via AppStorage.get inside onMenuPick')
})

test('LOC-3Jb regression: exactly one @Watch(\'onMenuPick\') in Composer.ets, on the counter composerMenuRev; composerMenuPick carries no @Watch (signal + counter both watched → onMenuPick ran twice → @ picker opened then closed)', () => {
  const watches = composer.match(/@Watch\('onMenuPick'\)/g) ?? []
  assert.equal(watches.length, 1, "Composer.ets has @Watch('onMenuPick') exactly once")
  // 唯一的那个 @Watch 挂在计数上
  assert.ok(/@StorageProp\('composerMenuRev'\) @Watch\('onMenuPick'\) menuPickRev: number = 0/.test(composer), "the single @Watch('onMenuPick') is on composerMenuRev")
  // 信号不带 @Watch: 同一行内不出现 composerMenuPick … @Watch, 也不出现 composerMenuPick 的 @StorageProp 声明
  assert.ok(!/@StorageProp\('composerMenuPick'\)[^\n]*@Watch\('onMenuPick'\)/.test(composer), "composerMenuPick does not carry @Watch('onMenuPick')")
  assert.ok(!/@StorageProp\('composerMenuPick'\)/.test(composer), 'composerMenuPick is not declared as a @StorageProp (read via AppStorage.get instead)')
  // 与工程里其它「信号 + 计数」同一做法: 只给计数挂 @Watch, 回调里读信号
  for (const rev of ['menuRev', 'tbRev', 'sideCtxRev', 'sideWsRev']) {
    assert.ok(new RegExp(`@StorageProp\\('${rev}'\\) @Watch\\('[A-Za-z]+'\\)`).test(index), `Index watches the counter ${rev}`)
  }
})

test('labels unchanged: ComposerMenu uses I18n comp.menuAt / comp.menuUpload / comp.menuFolder with at-sign / paperclip / folder-plus', () => {
  for (const [icon, key] of [['at-sign', 'comp.menuAt'], ['paperclip', 'comp.menuUpload'], ['folder-plus', 'comp.menuFolder']]) {
    assert.ok(composerMenu.includes(`icon: '${icon}', label: this.L('${key}')`), `${icon} → ${key}`)
  }
  assert.ok(/\.width\(200\)/.test(composerMenu) && /\.padding\(5\)/.test(composerMenu) && /\.height\(Metrics\.menuItemH\)/.test(composerMenu) && /\.borderRadius\(Metrics\.menuRadius\)/.test(composerMenu), 'size / padding / row height / radius unchanged')
  assert.ok(/\.shadow\(\{ radius: Th\.shadow\('md'\)\.radius/.test(composerMenu), 'shadow md unchanged')
})
