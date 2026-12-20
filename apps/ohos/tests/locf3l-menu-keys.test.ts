import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { MK, menuKeyAction, menuKeyHeldWhileCovered, nextSelectableIndex, MenuKeyContext, type MenuKeyAction } from './menu-keys.ts'
import { KEY } from './cmdk.ts'

// LOC-F3l(2026-12-13):菜单的键盘导航 —— Windows ui/Menu.tsx 的 nextSelectable(L48-54)与 onKeyDown(L167-186)的判定部分。
// 这里跑的是 tests/menu-keys.ts(与 model/MenuKeys.ets 一字不差, 见最后一条)。
const here = dirname(fileURLToPath(import.meta.url))
const lf = (file: string): string => readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
const count = (text: string, what: string): number => text.split(what).length - 1
const once = (text: string, what: string, label: string): void => { assert.equal(count(text, what), 1, `${label}: 应恰好一次`) }
const act = (code: number, cursor = -1, cursorHasSub = false, isSub = false, escCloses = false): MenuKeyAction => {
  const ctx = new MenuKeyContext()
  ctx.cursor = cursor
  ctx.cursorHasSub = cursorHasSub
  ctx.isSub = isSub
  ctx.escCloses = escCloses
  return menuKeyAction(code, ctx)
}
const SDK_KEYCODES = 'C:/Program Files/Huawei/DevEco Studio/sdk/default/openharmony/ets/api/@ohos.multimodalInput.keyCode.d.ts'

test('LOC-F3l 键值:与 SDK 的 @ohos.multimodalInput.keyCode.d.ts 逐个对上(SDK 不在这台机器上时跳过并写明)', () => {
  // 2026-12-13 的教训:凭印象把 ↓ 记成 2015(其实是 →), 第一批键盘证据全错 —— 所以键值只认 SDK 的表。
  if (!existsSync(SDK_KEYCODES)) { assert.ok(true, 'SDK 不在这台机器上, 这一条跳过'); return }
  const d = lf(SDK_KEYCODES)
  const table: Array<[string, number]> = [
    ['DPAD_UP', MK.UP], ['DPAD_DOWN', MK.DOWN], ['DPAD_LEFT', MK.LEFT], ['DPAD_RIGHT', MK.RIGHT],
    ['ENTER', MK.ENTER], ['SPACE', MK.SPACE], ['TAB', MK.TAB], ['MOVE_HOME', MK.HOME], ['MOVE_END', MK.END], ['ESCAPE', MK.ESC],
  ]
  for (const [name, value] of table) {
    const m = new RegExp(`KEYCODE_${name} = (\\d+),`).exec(d)
    assert.ok(m, `SDK 的表里没有 KEYCODE_${name}`)
    assert.equal(Number(m![1]), value, `KEYCODE_${name}`)
  }
})

test('LOC-F3l 键值:方向与 Enter / 空格 / Esc 与全局快捷键那张表(model/Cmdk.ets 的同名副本)一致', () => {
  assert.equal(MK.UP, KEY.UP)
  assert.equal(MK.DOWN, KEY.DOWN)
  assert.equal(MK.ENTER, KEY.ENTER)
  assert.equal(MK.SPACE, KEY.SPACE)
  assert.equal(MK.ESC, KEY.ESC)
  assert.deepEqual([MK.UP, MK.DOWN, MK.LEFT, MK.RIGHT], [2012, 2013, 2014, 2015])
  assert.deepEqual([MK.HOME, MK.END], [2081, 2082])
})

test('LOC-F3l 光标:还没有光标的时候 ↓ 落在第一个能选的项、↑ 落在最后一个(Windows from === null)', () => {
  assert.equal(nextSelectableIndex([true, true, true], -1, 1), 0)
  assert.equal(nextSelectableIndex([true, true, true], -1, -1), 2)
  assert.equal(nextSelectableIndex([false, false, true, false, true], -1, 1), 2)
  assert.equal(nextSelectableIndex([false, false, true, false, true], -1, -1), 4)
})

test('LOC-F3l 光标:到头回到另一头, 一次走一格(Windows (a + dir + n) % n)', () => {
  assert.equal(nextSelectableIndex([true, true, true], 0, 1), 1)
  assert.equal(nextSelectableIndex([true, true, true], 1, 1), 2)
  assert.equal(nextSelectableIndex([true, true, true], 2, 1), 0, '最后一项往下 = 第一项')
  assert.equal(nextSelectableIndex([true, true, true], 0, -1), 2, '第一项往上 = 最后一项')
  assert.equal(nextSelectableIndex([true, true, true], 2, -1), 1)
})

test('LOC-F3l 光标:跳过分隔线、标题行、禁用项(Windows selectable)', () => {
  // 0 新建会话  1 设置  2 键盘快捷键  3 分隔线(不能选)  4 手机远程控制  5 语言 ▸  6 分隔线  7 禁用项  8 检查更新
  const sel = [true, true, true, false, true, true, false, false, true]
  assert.equal(nextSelectableIndex(sel, 2, 1), 4)
  assert.equal(nextSelectableIndex(sel, 4, -1), 2)
  assert.equal(nextSelectableIndex(sel, 5, 1), 8, '越过分隔线与禁用项')
  assert.equal(nextSelectableIndex(sel, 8, -1), 5)
  assert.equal(nextSelectableIndex(sel, 8, 1), 0)
})

test('LOC-F3l 光标:一个能选的项都没有、或者列表是空的 = -1(调用方据此不动)', () => {
  assert.equal(nextSelectableIndex([false, false], -1, 1), -1)
  assert.equal(nextSelectableIndex([false, false], 0, 1), -1)
  assert.equal(nextSelectableIndex([], -1, 1), -1)
  assert.equal(nextSelectableIndex([], -1, -1), -1)
})

test('LOC-F3l 动作:↓ ↑ Home End Enter 空格 Tab 不看光标在哪(Windows onKeyDown 前几个 case)', () => {
  for (const cursor of [-1, 0, 3]) {
    assert.equal(act(MK.DOWN, cursor), 'down')
    assert.equal(act(MK.UP, cursor), 'up')
    assert.equal(act(MK.HOME, cursor), 'home')
    assert.equal(act(MK.END, cursor), 'end')
    assert.equal(act(MK.ENTER, cursor), 'enter')
    assert.equal(act(MK.SPACE, cursor), 'enter')
    assert.equal(act(MK.TAB, cursor), 'tab')
  }
})

test('LOC-F3l 动作:→ 只在光标所在的项有子菜单时才是「展开」;否则拦下不动(stay)', () => {
  // stay:这个平台上没人处理的方向键会触发系统的焦点导航、把焦点从菜单里移走(取证机实测);Windows 上什么都不发生
  assert.equal(act(MK.RIGHT, -1, false), 'stay', '没有光标')
  assert.equal(act(MK.RIGHT, -1, true), 'stay', '光标都没有, 说不上子菜单')
  assert.equal(act(MK.RIGHT, 5, false), 'stay', '光标在普通的项上')
  assert.equal(act(MK.RIGHT, 5, true), 'right')
})

test('LOC-F3l 动作:← 只有在子菜单里才是「关自己」;根菜单里拦下不动(stay)', () => {
  assert.equal(act(MK.LEFT, -1, false, false), 'stay')
  assert.equal(act(MK.LEFT, 2, false, false), 'stay')
  assert.equal(act(MK.LEFT, -1, false, true), 'left')
  assert.equal(act(MK.LEFT, 1, false, true), 'left')
})

test('LOC-F3l 动作:Esc —— 宿主说了自己关的(不在根容器层栈里的菜单)是 escape;根层的菜单不管它(none), 照旧冒到根容器关最上面一层', () => {
  for (const escCloses of [false, true]) {
    for (const isSub of [false, true]) assert.equal(act(MK.ESC, 1, true, isSub, escCloses), escCloses ? 'escape' : 'none', `escCloses=${escCloses} isSub=${isSub}`)
  }
  assert.equal(act(MK.ESC), 'none', '缺省:不管')
})

test('LOC-F3l 动作:别的键都是 none —— 字母、Ctrl+, 的逗号、修饰键照旧冒到根容器(全局快捷键还在)', () => {
  for (const code of [2027, 2043, 2072, 0, 2055, 2119]) {
    for (const isSub of [false, true]) assert.equal(act(code, 1, true, isSub, true), 'none', `键 ${code}`)
  }
})

test('LOC-F3l 被面板盖住:移动 / 选中 / 拦下的动作都挡住不动;Esc(escape)与没动作的键(none)放过去', () => {
  // 取证机探针(2026-12-13):菜单开着时按 Ctrl+K, 命令面板盖在菜单上、焦点还留在菜单里(这台平台面板的搜索框自己拿不到焦点)。
  // 放过去的话 ↓ 会在面板底下移动菜单的高亮、Enter 会选中看不见的那一行, 没人处理的方向键还会把焦点带走;Esc 必须放过去 —— 根容器关最上面一层。
  for (const a of ['down', 'up', 'home', 'end', 'right', 'left', 'enter', 'tab', 'stay'] as MenuKeyAction[]) assert.equal(menuKeyHeldWhileCovered(a), true, `${a} 挡住`)
  for (const a of ['none', 'escape'] as MenuKeyAction[]) assert.equal(menuKeyHeldWhileCovered(a), false, `${a} 放过去`)
})

test('LOC-F3l 判定的出口写全了:动作的类型里有 stay 与 escape, 状况里有「Esc 要不要自己关」, 三个判定各只有一处', () => {
  const src = lf(join(here, '..', 'entry', 'src', 'main', 'ets', 'model', 'MenuKeys.ets'))
  once(src, "| 'enter' | 'tab' | 'stay' | 'escape'", '动作的类型')
  once(src, 'escCloses: boolean = false', '状况')
  for (const s of ["return ctx.cursor >= 0 && ctx.cursorHasSub ? 'right' : 'stay'", "return ctx.isSub ? 'left' : 'stay'", "return ctx.escCloses ? 'escape' : 'none'"]) once(src, s, '判定')
  once(src, "return act !== 'none' && act !== 'escape'", '盖住的时候挡哪些')
})

test('绑定:tests/menu-keys.ts 与 model/MenuKeys.ets 一字不差', () => {
  const ets = lf(join(here, '..', 'entry', 'src', 'main', 'ets', 'model', 'MenuKeys.ets'))
  assert.equal(lf(join(here, 'menu-keys.ts')), ets)
})
