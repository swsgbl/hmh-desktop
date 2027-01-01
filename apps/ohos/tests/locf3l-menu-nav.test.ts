import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

// LOC-F3l(2026-12-13):菜单认键盘(Windows ui/Menu.tsx:onKeyDown 与 nextSelectable)—— AppMenu / ComposerMenu 与各宿主的接线。
// 背景:深开鸿的菜单原先只认 Esc(取证机 keys1-*);探针证实菜单容器可获焦、按键沿「行 → 容器 → 根」冒泡。这里的断言读真实源码。
// 取证机探针包(F3LP 日志)另外量出来、写进断言的五件事:没有动作的 ← → 也要拦下(不然系统的方向键焦点导航把焦点移走);
// 不在根容器层栈里的菜单 Esc 自己关;焦点在菜单消失的那一下就还(隔 30ms 会抢走同一帧里别的层刚拿到的焦点);
// 被全局快捷键一并关掉的菜单不还焦点(会抢走 Ctrl+F 的侧栏搜索框的);命令面板 / 快捷键面板盖在上面时菜单里移动 / 选中的键拦住不动。
const etsRoot = fileURLToPath(new URL('../entry/src/main/ets/', import.meta.url))
const rd = (rel: string): string => readFileSync(join(etsRoot, rel), 'utf8').replace(/\r\n/g, '\n')
const ME = rd('components/Menu.ets')
const CM = rd('components/ComposerMenu.ets')
const IX = rd('pages/Index.ets')
const SB = rd('pages/Sidebar.ets')
const FP = rd('components/FilesPane.ets')
const PMM = rd('components/ProviderModelMenu.ets')   // LOC-F3m:添加模型服务的模型下拉(根层的第七个菜单;AppMenu 的接线在它里面)
const count = (text: string, what: string): number => text.split(what).length - 1
const once = (text: string, what: string, label: string): void => { assert.equal(count(text, what), 1, `${label}: 应恰好一次`) }
/** 从某个成员的头一行到它的收尾(缩进 2 格的 }) */
const body = (text: string, head: string): string => {
  const a = text.indexOf(head)
  assert.ok(a >= 0, `${head.slice(0, 50)} 还在`)
  const b = text.indexOf('\n  }\n', a)
  assert.ok(b > a, `${head.slice(0, 50)} 的收尾还在`)
  return text.slice(a, b)
}
/** 整棵源码树拼起来(找 id 用) */
const tree = (dir: string): string => readdirSync(dir, { withFileTypes: true }).map((e) => (e.isDirectory() ? tree(join(dir, e.name)) : e.name.endsWith('.ets') ? readFileSync(join(dir, e.name), 'utf8') : '')).join('\n')
const ALL = tree(etsRoot)

test('LOC-F3l AppMenu 容器:认键盘的菜单容器可获焦、以 focusId 为 id、处理按键、记焦点', () => {
  // POL3 起容器按 widthNow() 定宽(带「移除」叉的工作区菜单随内容加宽); 这里要的是最外层容器那一段
  const tail = ME.slice(ME.lastIndexOf('    .width(this.widthNow())\n'))
  once(tail, '.id(this.focusId)', '容器 id')
  once(tail, ".focusable(this.focusId !== '')", '容器可获焦(focusId 为空 = 不认键盘)')
  once(tail, '.onKeyEvent((e: KeyEvent): boolean => { return this.onMenuKey(e) })', '容器处理按键')
  once(tail, '.onFocus(() => { this.menuFocused = true })', '记焦点')
  once(tail, '.onBlur(() => { this.menuFocused = false })', '记失焦')
  for (const s of ["import { MK, MenuKeyContext, menuKeyAction, menuKeyHeldWhileCovered, nextSelectableIndex } from '../model/MenuKeys'", 'export function focusMenuNode(id: string): void {']) once(ME, s, '引入与出口')
  once(body(ME, 'export function focusMenuNode(id: string): void {'), 'focusControl.requestFocus(id)', '要焦点')
})

test('LOC-F3l AppMenu 入参与状态:五个入参、关掉的回调、子菜单是不是键盘展开的、光标与焦点', () => {
  for (const s of ["@Prop focusId: string = ''", "@Prop returnFocusId: string = ''", '@Prop startAtFirst: boolean = false', "@Prop ownerId: string = ''",
    '@Prop escCloses: boolean = false', 'onClose: () => void = () => {}', '@State subKeyboard: boolean = false', 'private kbIndex: number = -1', 'private menuFocused: boolean = false',
    "@StorageProp('menuKbRev') @Watch('onMenuKbBack') menuKbRev: number = 0", "@StorageProp('menuKbCovered') menuKbCovered: boolean = false", 'private openedCloseAll: number = 0']) once(ME, s, '入参与状态')
})

test('LOC-F3l AppMenu 挂上之后:先记下「一并关掉」的计数;根菜单一打开就拿焦点;键盘打开的子菜单一开始高亮第一项;悬停展开的子菜单不拿焦点', () => {
  const a = body(ME, '  aboutToAppear(): void {')
  assert.ok(a.startsWith("  aboutToAppear(): void {\n    this.openedCloseAll = AppStorage.get<number>('menuKbCloseAll') ?? 0\n"), '头一件事:记下打开时的计数(没接键盘的菜单也一样记)')
  assert.ok(a.includes("if (this.focusId === '') {\n      return\n    }"), '没接键盘的菜单什么都不做')
  assert.ok(a.includes("if (this.startAtFirst) {\n      this.setCursor(nextSelectableIndex(this.selectableFlags(), -1, 1))\n    }"), '键盘打开的子菜单高亮第一项')
  assert.ok(a.includes("if (this.ownerId === '' || this.startAtFirst) {\n      const id = this.focusId\n      setTimeout(() => { focusMenuNode(id) }, 30)\n    }"), '根菜单或键盘展开的子菜单才拿焦点(挂上之后 30ms:节点得先挂上)')
  const f = body(ME, '  private selectableFlags(): boolean[] {')
  assert.ok(f.includes('out.push(!this.isSepRow(m) && !m.isLabel && !m.disabled)'), '能选的项 = 普通项且没禁用')
  const c = body(ME, '  private setCursor(index: number): void {')
  assert.ok(c.includes('this.kbIndex = index\n    this.hover = this.items[index].id'), '光标落地 = 高亮跟着走')
  assert.ok(c.includes('if (index < 0 || index >= this.items.length) {\n      return\n    }'), '越界不动(一个能选的项都没有时传进来的是 -1)')
})

test('LOC-F3l AppMenu 卸载:焦点还在菜单里的时候才还给触发钮, 而且就在消失的这一下还;子菜单还通知父菜单光标回到哪一项', () => {
  const d = body(ME, '  aboutToDisappear(): void {')
  assert.ok(d.includes("if (this.focusId !== '' && this.menuFocused && (AppStorage.get<number>('menuKbCloseAll') ?? 0) === this.openedCloseAll) {"), '只在本菜单有焦点时才还, 且不是被全局快捷键一并关掉的')
  assert.ok(d.includes("if (owner !== '') {\n        AppStorage.setOrCreate('menuKbReq', owner)\n        AppStorage.setOrCreate('menuKbRev', (AppStorage.get<number>('menuKbRev') ?? 0) + 1)\n      }"), '子菜单发信号')
  assert.ok(d.includes("if (back !== '') {") && d.includes('focusMenuNode(back)'), '焦点还给 returnFocusId')
  // 取证机探针(2026-12-13):隔 30ms 再还, 会把同一帧里刚拿到焦点的层(Ctrl+F 的侧栏搜索框、「引用」选择器的搜索框)的焦点抢走;先还, 后到的请求自然后到先得
  assert.equal(count(d, 'setTimeout'), 0, '不隔 30ms 再还')
  assert.ok(d.includes("AppStorage.setOrCreate(this.subHostKey + 'Id', '')"), '原先收子菜单的那一句还在')
})

test('LOC-F3l AppMenu 按键:只看按下;四个方向键移光标;Enter 选中光标所在的项、没有光标就关菜单;→ 展开子菜单;← 与 Esc(自己关的)关自己', () => {
  const k = body(ME, '  private onMenuKey(e: KeyEvent): boolean {')
  assert.ok(k.includes("if (e.type !== KeyType.Down) {\n      return false\n    }"), '松开的不算')
  assert.ok(k.includes("ctx.cursor = this.kbIndex\n    ctx.cursorHasSub = has && !m.disabled && m.children.length > 0\n    ctx.isSub = this.ownerId !== ''\n    ctx.escCloses = this.escCloses"), '按键时的状况')
  once(k, 'const has = this.kbIndex >= 0 && this.kbIndex < this.items.length', '有没有光标')
  once(k, 'const act = menuKeyAction(e.keyCode, ctx)', '按键判定')
  const held = 'if (this.menuKbCovered && menuKeyHeldWhileCovered(act)) {\n      return true\n    }'
  once(k, held, '面板盖在上面: 移动 / 选中的键拦住不动')
  assert.ok(k.indexOf(held) > k.indexOf('const act = menuKeyAction(e.keyCode, ctx)') && k.indexOf(held) < k.indexOf("if (act === 'down')"), '先判盖没盖住, 再动光标')
  assert.equal(count(k, 'menuKbCovered'), 1, '盖住与否只判这一处(不整体不认键: 放过去的方向键会把焦点带走)')
  for (const s of ['this.moveCursor(nextSelectableIndex(this.selectableFlags(), this.kbIndex, 1))', 'this.moveCursor(nextSelectableIndex(this.selectableFlags(), this.kbIndex, -1))',
    'this.moveCursor(nextSelectableIndex(this.selectableFlags(), -1, 1))', 'this.moveCursor(nextSelectableIndex(this.selectableFlags(), -1, -1))']) once(k, s, '四个方向键')
  assert.ok(k.includes("} else if (act === 'enter') {\n      if (has) {\n        this.pick(m, this.kbIndex, true)\n      } else {\n        this.onClose()\n      }\n    }"), 'Enter: 有光标 = 选中, 没有光标 = 关菜单')
  assert.ok(k.includes("} else if (act === 'right') {\n      if (has) {\n        this.openSubByKeyboard(m, this.kbIndex)\n      }\n    } else if (act === 'left') {\n      this.onClose()\n    } else if (act === 'escape') {\n      this.onClose()\n    }"), '→ 展开子菜单, ← 与「自己关的 Esc」关自己')
  assert.ok(k.endsWith("return act !== 'none'"), '处理了的键(含没有动作、只拦下的 ← →)才不再往根容器冒;none 的照旧冒')
  assert.equal(/'stay'/.test(k), false, 'stay 没有分支: 拦下、不动')
  assert.equal(/2070|MK\.ESC/.test(k), false, '键值不在这里判(Esc 是 escape 还是 none 由纯判定按 escCloses 决定)')
})

test('LOC-F3l AppMenu 移光标:停掉悬停的子菜单计时;移到别的项上时子菜单收起', () => {
  const m = body(ME, '  private moveCursor(index: number): void {')
  assert.ok(m.includes('this.clearSubTimer()\n    this.setCursor(index)'), '先停计时再落光标')
  assert.ok(m.includes('if (index < 0 || index >= this.items.length) {\n      return\n    }'), '越界不动')
  assert.ok(m.includes("if (this.subId !== '' && m.id !== this.subId) {\n      this.closeSub()\n    }"), '子菜单只在它挂的那一项高亮期间存在')
  const o = body(ME, '  private openSubByKeyboard(m: MenuItem, index: number): void {')
  assert.ok(o.includes('this.subKeyboard = true\n    this.subId = m.id\n    this.subY = this.rowTop(index)\n    this.publishSub(m.id, this.subY)'), '→ / Enter 展开子菜单')
  const c = body(ME, '  private closeSub(): void {')
  assert.ok(c.includes("this.subId = ''\n    this.publishSub('', 0)"), '收子菜单')
})

test('LOC-F3l AppMenu 子菜单关掉之后光标回去:自己栈里的走 subClosedByChild;宿主渲染的走 menuKbReq, 只有还挂着它的父菜单才接', () => {
  const s = body(ME, '  private subClosedByChild(): void {')
  assert.ok(s.includes('const id = this.subId\n    this.closeSub()'), '先记下它挂的那一项, 再收')
  assert.ok(s.includes('if (this.items[i].id === id) {\n        this.setCursor(i)'), '光标回到那一项')
  const b = body(ME, '  private onMenuKbBack(): void {')
  assert.ok(b.includes("const id = AppStorage.get<string>('menuKbReq') ?? ''\n    if (id !== '' && this.subId === id) {"), '只有还挂着这个子菜单的父菜单才接')
})

test('LOC-F3l AppMenu 子菜单的开与关:是不是键盘展开的一并通知宿主;自己栈里渲染的子菜单也认键盘', () => {
  const p = body(ME, '  private publishSub(id: string, y: number): void {')
  assert.ok(p.includes("AppStorage.setOrCreate(this.subHostKey + 'Kb', id !== '' && this.subKeyboard)"), 'Kb 一并发布')
  once(ME, '  private pick(m: MenuItem, index: number, keyboard: boolean = false): void {', 'pick 的入参')
  once(ME, '      this.subKeyboard = keyboard\n      this.publishSub(m.id, this.subY)', '键盘选中时记下')
  once(ME, '        this.subKeyboard = false\n        this.publishSub(id, y)', '悬停展开的不算键盘展开')
  const nested = ME.slice(ME.indexOf('    if (this.subId !== \'\' && this.subHostKey === \'\') {'))
  for (const s of ["focusId: this.focusId === '' ? '' : this.focusId + '-sub', returnFocusId: this.focusId,", 'startAtFirst: this.subKeyboard, ownerId: this.subId, escCloses: this.escCloses, onClose: () => { this.subClosedByChild() }']) once(nested, s, '栈里的子菜单')
  assert.ok(nested.includes('.zIndex(201)'), '层级行没动')
})

test('LOC-F3l 高亮只有一个状态:isActive 与三处取色原样不动, 鼠标进了哪一行光标就跟到哪一行', () => {
  once(ME, 'return (this.hover === m.id || this.subId === m.id) && !m.disabled', 'isActive')
  once(ME, ".linearGradient(Th.solid(this.isActive(m) ? this.tc(Th.c.accent) : Color.Transparent))", '高亮底色')
  // LOC-F3m:悬停里多了一行「告诉宿主光标到了第几项」(长列表菜单据此把光标行滚进视野, cursorKey 为空的宿主不受影响), 之后才是展开子菜单的安排
  once(ME, '            this.kbIndex = index   // LOC-F3l:鼠标进了哪一行, 键盘光标就跟到哪一行(Windows onMouseEnter → setActive(i))\n            this.tellCursor(index)\n            this.scheduleSub(m, index)', '鼠标进了哪一行, 光标跟到哪一行')
  once(ME, "          this.hover = h ? m.id : ''", '悬停状态照旧')
})

test('LOC-F3l ComposerMenu:三行都能选;认键盘时容器可获焦;Enter 选中光标所在的行, 没有光标就关菜单;关掉后焦点回「+」钮', () => {
  for (const s of ['const ROW_IDS: string[] = [MENU_AT, MENU_UPLOAD, MENU_FOLDER]', 'const ROW_SELECTABLE: boolean[] = [true, true, true]',
    '@Prop keyboard: boolean = false', "@Prop returnFocusId: string = ''", 'onClose: () => void = () => {}', 'private kbIndex: number = -1', 'private menuFocused: boolean = false',
    "@StorageProp('menuKbCovered') menuKbCovered: boolean = false", 'private openedCloseAll: number = 0',
    "import { MK, MenuKeyContext, menuKeyAction, menuKeyHeldWhileCovered, nextSelectableIndex } from '../model/MenuKeys'"]) once(CM, s, '入参与状态')
  assert.equal(count(CM, 'this.menuHover === r.id ?'), 3, '图标 / 文字 / 底色三处的高亮条件原样不动(鼠标与键盘共用 menuHover)')
  once(CM, "    .focusable(this.keyboard)   // LOC-F3l:认键盘的菜单容器可获焦(按键沿「焦点 → 父链」冒泡, 所以处理写在容器上)\n    .onKeyEvent((e: KeyEvent): boolean => { return this.onMenuKey(e) })", '容器可获焦、处理按键')
  const ca = body(CM, '  aboutToAppear(): void {')
  assert.ok(ca.startsWith("  aboutToAppear(): void {\n    this.openedCloseAll = AppStorage.get<number>('menuKbCloseAll') ?? 0\n"), '头一件事:记下打开时的计数')
  assert.ok(ca.includes("if (this.keyboard) {\n      setTimeout(() => { focusMenuNode('p-menu-composer') }, 30)\n    }"), '挂上之后拿焦点')
  const d = body(CM, '  aboutToDisappear(): void {')
  assert.ok(d.includes("if (this.keyboard && this.menuFocused && this.returnFocusId !== '' && (AppStorage.get<number>('menuKbCloseAll') ?? 0) === this.openedCloseAll) {"), '只在有焦点时才还, 且不是被全局快捷键一并关掉的')
  assert.ok(d.includes('focusMenuNode(back)'), '焦点还给「+」钮')
  assert.equal(count(d, 'setTimeout'), 0, '不隔 30ms 再还(与 AppMenu 同理)')
  const k = body(CM, '  private onMenuKey(e: KeyEvent): boolean {')
  assert.ok(k.includes('ctx.cursor = this.kbIndex\n    ctx.cursorHasSub = false\n    ctx.isSub = false\n    ctx.escCloses = false'), '没有子菜单;「+」菜单在根容器的层栈里, Esc 照旧冒到根容器')
  assert.ok(k.includes("if (e.type !== KeyType.Down) {\n      return false\n    }"), '松开的不算')
  once(k, 'const act = menuKeyAction(e.keyCode, ctx)', '按键判定')
  once(k, 'if (this.menuKbCovered && menuKeyHeldWhileCovered(act)) {\n      return true\n    }', '面板盖在上面: 移动 / 选中的键拦住不动(与 AppMenu 同理)')
  assert.equal(count(k, 'menuKbCovered'), 1, '盖住与否只判这一处')
  for (const s of ['this.moveCursor(nextSelectableIndex(ROW_SELECTABLE, this.kbIndex, 1))', 'this.moveCursor(nextSelectableIndex(ROW_SELECTABLE, this.kbIndex, -1))',
    'this.moveCursor(nextSelectableIndex(ROW_SELECTABLE, -1, 1))', 'this.moveCursor(nextSelectableIndex(ROW_SELECTABLE, -1, -1))']) once(k, s, '「+」菜单的四个方向键')
  assert.ok(k.includes("if (this.kbIndex >= 0 && this.kbIndex < ROW_IDS.length) {\n        this.onPick(ROW_IDS[this.kbIndex])\n      } else {\n        this.onClose()\n      }"), 'Enter: 有光标 = 选中, 没有光标 = 关菜单')
  assert.ok(k.endsWith("return act !== 'none'"), '处理了的键才不再冒泡')
  assert.equal(/'stay'|2070|MK\.ESC/.test(k), false, '拦下不动的 ← → 与 Esc 都不在这里判')
  const mc = body(CM, '  private moveCursor(index: number): void {')
  assert.ok(mc.includes('this.kbIndex = index\n    this.menuHover = ROW_IDS[index]'), '光标落地 = 高亮跟着走')
  assert.ok(mc.includes('if (index < 0 || index >= ROW_IDS.length) {\n      return\n    }'), '越界不动')
  once(CM, '        this.kbIndex = ROW_IDS.indexOf(r.id)', '鼠标进了哪一行, 光标跟到哪一行')
})

test('LOC-F3l 宿主接线:根层七个菜单(LOC-F3m 多了配置模型服务的模型下拉)、「+」菜单、侧栏过滤菜单、文件页工作区菜单都给了 focusId;能回到触发钮的都给了 returnFocusId', () => {
  const want: Array<[string, string, string]> = [
    ['mk-ws', 'tip-ws', IX], ['mk-doc', 'tip-doc', IX], ['mk-model', 'tip-model', IX], ['mk-more', 'tip-more', IX],
    ['mk-side-filter', 'tip-sb-filter', SB], ['mk-files-ws', 'tip-ws-picker', FP],
  ]
  for (const [focus, back, text] of want) once(text, `focusId: '${focus}', returnFocusId: '${back}',`, `${focus}`)
  for (const focus of ['mk-ctx', 'mk-side-ws']) once(IX, `focusId: '${focus}', onClose: () => { this.closeMenus() }`, focus)
  assert.equal(count(IX, 'onClose: () => { this.closeMenus() }'), 7, '根层七个菜单: 没有光标时按 Enter = 关菜单')
  // LOC-F3m:模型下拉是根层的第七个菜单, 画在根层、AppMenu 的接线在 ProviderModelMenu.ets 里(超上限走限高滚动、否则直铺 —— 两个分支接线相同)
  once(IX, "ProviderModelMenu({ items: this.pvMenuItems, box: this.pvMenuBox, onClose: () => { this.closeMenus() } })", '模型下拉挂在根层')
  for (const s of ["signalKey: 'pvMenuPick', menuW: this.menuW, cursorKey: 'pvMenuCursor',", "startAtFirst: this.box.startAtFirst, focusId: 'mk-pv-model', returnFocusId: 'pv-model', onClose: () => { this.onClose() }"]) {
    assert.equal(count(PMM, s), 2, `模型下拉的两个分支都要有: ${s}`)
  }
  assert.equal(count(PMM, '.id(\'p-menu-provider-model\')'), 2, '模型下拉的结构导出 id 两个分支都有')
  for (const s of ["focusId: 'mk-more-sub', returnFocusId: 'mk-more', ownerId: this.moreSubId, startAtFirst: this.moreSubKb,", "onClose: () => { this.moreSubId = '' }",
    "@StorageProp('moreSubKb') moreSubKb: boolean = false"]) once(IX, s, '「语言 ▸」子菜单')
  for (const s of ["keyboard: true, returnFocusId: 'tip-composer-add',", 'onClose: () => { this.composerMenuOpen = false },']) once(IX, s, '「+」菜单')
})

test('LOC-F3l Esc 归哪个菜单关:不在根容器层栈里的两个菜单(侧栏过滤 / 文件页工作区)自己关;根层的菜单不自己关, 照旧冒到根容器去关最上面一层', () => {
  // 取证机探针(2026-12-13):侧栏过滤菜单开着时按 Esc, 根容器的层栈里没有它 —— 菜单留在屏幕上(Windows 上每个菜单 Esc 都关)
  for (const s of ["focusId: 'mk-side-filter', returnFocusId: 'tip-sb-filter', escCloses: true,", 'onClose: () => { this.filterMenuOpen = false }']) once(SB, s, '侧栏过滤菜单')
  for (const s of ["focusId: 'mk-files-ws', returnFocusId: 'tip-ws-picker', escCloses: true,", 'onClose: () => { this.wsMenuOpen = false }']) once(FP, s, '文件页工作区菜单')
  assert.equal(count(IX, 'escCloses'), 0, '根层的菜单不自己关 Esc')
  assert.equal(count(CM, 'escCloses: true'), 0, '「+」菜单在根容器的层栈里, 不自己关 Esc')
  // LOC-F3m:模型下拉同样在根容器的层栈里(设置层之上), 不自己关 Esc;关的那一下走 closeLayer('pvMenu')
  assert.equal(count(PMM, 'escCloses'), 0, '模型下拉在根容器的层栈里, 不自己关 Esc')
  once(IX, "if (this.pvMenuOpen) { want.push('pvMenu') }", '模型下拉登记进层栈')
  assert.ok(IX.indexOf("if (this.pvMenuOpen) { want.push('pvMenu') }") > IX.indexOf("if (this.settingsOpen) { want.push('settings') }"), '模型下拉应登记在设置层之后(打开在后, Esc 先关它)')
  once(IX, "else if (id === 'pvMenu') { this.pvMenuOpen = false }", '关模型下拉的那一句')
})

test('LOC-F3l 面板盖在菜单上:命令面板 / 快捷键面板一开一关就发布 menuKbCovered;两个菜单读它, 盖着的时候移动 / 选中的键拦住不动、Esc 照旧冒', () => {
  // 取证机探针(2026-12-13):菜单开着时按 Ctrl+K, 命令面板盖在菜单上、焦点还留在菜单里(这台平台面板的搜索框自己拿不到焦点) —— 那时按 Enter 会选中面板底下的那一行。
  // Windows(ui/dialog.ts useDialogFocus):面板打开时焦点进面板、菜单收不到按键;面板关掉时焦点回到菜单项, 菜单接着认键盘。
  for (const s of ["@State @Watch('onPanelsChange') cmdkOpen: boolean = false", "@State @Watch('onPanelsChange') shortcutsOpen: boolean = false"]) once(IX, s, '两个面板的状态挂上监听')
  assert.ok(body(IX, '  private onPanelsChange(): void {').includes("AppStorage.setOrCreate('menuKbCovered', this.cmdkOpen || this.shortcutsOpen)"), '任何一个开着 = 盖住了')
  assert.equal(count(IX, "'menuKbCovered'"), 1, '只有这一个地方发布')
  assert.equal(count(ME, "'menuKbCovered'") + count(CM, "'menuKbCovered'"), 2, '两个菜单各自读它, 别处不碰')
})

test('LOC-F3l 被全局快捷键一并关掉的菜单不还焦点:closeAllLayers 每次计数;菜单打开时记下, 关掉时数变了就不还', () => {
  // 取证机探针(2026-12-13):菜单开着时按 Ctrl+F, 菜单关了, 但侧栏搜索框没拿到焦点 —— 被菜单「消失时还焦点」的那一下抢了。
  // Windows:closeAllLayers 之后搜索框的 focus() 排在 setTimeout(0) 里, 后到、拿到焦点;这里搜索框的请求排在同一帧的前面, 所以这一次菜单不还。
  const c = body(IX, '  private closeAllLayers(): void {')
  assert.ok(c.includes("AppStorage.setOrCreate('menuKbCloseAll', (AppStorage.get<number>('menuKbCloseAll') ?? 0) + 1)"), '每次一并关掉都加一')
  assert.equal(count(IX, "'menuKbCloseAll'"), 2, '只有 closeAllLayers 那一句碰它(写一次、读一次)')
  assert.equal(count(ME, "'menuKbCloseAll'"), 2, 'AppMenu: 打开时读一次, 关掉时比一次')
  assert.equal(count(CM, "'menuKbCloseAll'"), 2, 'ComposerMenu: 同上')
  // 不在根层栈里的两个菜单也要跟着收起(取证机 h05:侧栏过滤菜单开着时按 Ctrl+F, 搜索框拿到了焦点、菜单还留着;Windows 上它们挂在层栈里、一起关)
  for (const [text, label, flag] of [[SB, '侧栏过滤菜单', 'filterMenuOpen'], [FP, '文件页工作区菜单', 'wsMenuOpen']] as Array<[string, string, string]>) {
    once(text, "@StorageProp('menuKbCloseAll') @Watch('onCloseAllReq') closeAllRev: number = 0", `${label} 听计数`)
    assert.ok(body(text, '  private onCloseAllReq(): void {').includes(`if (this.${flag}) {\n      this.${flag} = false\n    }`), `${label} 一并关掉时收起`)
  }
})

test('LOC-F3l 接线自检:各菜单的 focusId 互不重复;还回去的触发钮 id 在源码树里真的有', () => {
  const hosts = [ME, CM, IX, SB, FP, PMM].join('\n')
  const ids = [...hosts.matchAll(/focusId: '([a-z-]+)'/g)].map((m) => m[1])
  assert.deepEqual([...new Set(ids)].sort(), ['mk-ctx', 'mk-doc', 'mk-files-ws', 'mk-model', 'mk-more', 'mk-more-sub', 'mk-pv-model', 'mk-side-filter', 'mk-side-ws', 'mk-ws'], '十处接线(LOC-F3m 多了 mk-pv-model)')
  assert.equal(ids.length, 11, '十处 + 模型下拉第二个分支里重复的一份')
  // focusId 不重复:除模型下拉(两个分支同一个 id)之外, 每个 id 只在一个宿主里出现一次
  for (const id of new Set(ids)) assert.equal(count(hosts, `focusId: '${id}'`), id === 'mk-pv-model' ? 2 : 1, `focusId ${id} 不重复`)
  assert.equal(count(hosts, "focusId: 'mk-"), 11, '没有表外的接线')
  for (const id of ['tip-ws', 'tip-composer-add', 'tip-sb-filter', 'tip-ws-picker', 'pv-model']) assert.equal(count(ALL, `.id('${id}')`) >= 1, true, `${id} 在源码树里`)
  assert.equal(count(ALL, ".id('tip-' + 'model')") >= 1, true, '模型钮的 id')
  assert.equal(count(ALL, ".id('tip-' + 'doc')") >= 1, true, 'doc button id is composed')
  assert.equal(count(ALL, "key: 'more', side: 16") >= 1, true, '⋯ 钮的 key(它的 id 是 tip- 加 key 拼出来的)')
})
