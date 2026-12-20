import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { chipFill, chipRing, ModelMenuBox, modelMenuHeight, modelMenuScroll, placeModelMenu, popupFill } from './provider-setup-view.ts'
import { placeMenuBelow } from './fix38-menu-below.ts'

// LOC-F3m(2026-12-13):配置模型服务这一块的纯计算 —— 模型下拉的定位与滚动、服务商 chip 的颜色。
// 这里跑的是 tests/provider-setup-view.ts(与 model/ProviderSetupView.ets 一字不差, 见最后一条)。
// Windows 基准只读:packages/ui-tokens/src/tokens.css(令牌)、apps/desktop/renderer/src/ui/{position.ts,Menu.tsx} 与 panels.css(规则原文)。
// 颜色的期望值两头对:一头是令牌逐通道算出来的, 另一头是 Windows 活的应用上量到的像素(浅色白卡、深色白卡两组)。
const here = dirname(fileURLToPath(import.meta.url))
const lf = (file: string): string => readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
const WIN = 'G:/hmh-desktop-wtA7/'
const TOKENS = lf(WIN + 'packages/ui-tokens/src/tokens.css')

/** Windows 活的应用上量到的像素(2026-12-13, f3m-win-setup.mjs 的截图, px.ps1 取色):[底, 1 像素描边] */
const MEASURED: Record<string, { off: number[][]; on: number[][] }> = {
  light: { off: [[240, 240, 240], [226, 226, 226]], on: [[224, 239, 255], [112, 180, 255]] },
  dark: { off: [[70, 70, 71], [85, 85, 85]], on: [[36, 63, 92], [23, 97, 174]] }
}

function blockOf(startMark: string): string {
  const a = TOKENS.indexOf(startMark)
  assert.ok(a >= 0, `tokens.css 缺 ${startMark}`)
  const b = TOKENS.indexOf('\n}', a)
  assert.ok(b > a)
  return TOKENS.slice(a, b)
}
function tok(block: string, name: string): string {
  const m = new RegExp('--' + name + ':\\s*([^;]+);').exec(block)
  assert.ok(m !== null, `令牌缺 --${name}`)
  return m![1].trim()
}
function colorOf(raw: string): { rgb: number[]; a: number } {
  const hex = /^#([0-9a-f]{6})$/i.exec(raw)
  if (hex !== null) {
    return { rgb: [parseInt(hex[1].slice(0, 2), 16), parseInt(hex[1].slice(2, 4), 16), parseInt(hex[1].slice(4, 6), 16)], a: 1 }
  }
  const rgb = /^rgb\((\d+) (\d+) (\d+)(?: \/ ([\d.]+)%)?\)$/.exec(raw)
  assert.ok(rgb !== null, `认不出的颜色: ${raw}`)
  return { rgb: [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])], a: rgb[4] !== undefined ? Number(rgb[4]) / 100 : 1 }
}
/** 测试这边照令牌独立再算一遍(不调被测的函数) */
function over(bg: number[], ink: number[], a: number): number[] {
  return bg.map((v, i) => Math.round(v + (ink[i] - v) * a))
}
const hexOf = (c: number[]): string => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
function rgbOf(hex: string): number[] {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]
}
function assertNear(actual: string, want: number[], what: string): void {
  const got = rgbOf(actual)
  for (let i = 0; i < 3; i++) {
    assert.ok(Math.abs(got[i] - want[i]) <= 1, `${what}: 得到 ${actual}, 应约 ${hexOf(want)}(第 ${i} 通道差 ${got[i] - want[i]})`)
  }
}

const THEMES: Array<[string, string, boolean]> = [['light', ':root {', false], ['dark', ":root[data-theme='dark'] {", true]]

test('LOC-F3m chip 颜色: 浅色 / 深色 × 白卡 / 分组底, 底与描边都与「令牌逐通道算出来」的一致', () => {
  for (const [name, mark, dark] of THEMES) {
    const b = blockOf(mark)
    const accent = colorOf(tok(b, 'hmh-accent'))
    const accentFill = colorOf(tok(b, 'hmh-accent-fill'))
    const fill = colorOf(tok(b, 'hmh-fill-secondary'))
    const hover = colorOf(tok(b, 'hmh-fill-primary'))
    const border = colorOf(tok(b, 'hmh-border'))
    const label2 = colorOf(tok(b, 'hmh-label-secondary'))
    assert.equal(accent.a, 1)
    assert.equal(label2.a, 1)
    assert.equal(accentFill.rgb.join(), accent.rgb.join(), `${name}: accent-fill 是强调色的透明版`)
    for (const [where, bgTok, grouped] of [['白卡', 'hmh-bg-elevated', false], ['分组底', 'hmh-bg-grouped', true]] as Array<[string, string, boolean]>) {
      const bg = colorOf(tok(b, bgTok)).rgb
      const tag = `${name} ${where}`
      const offFill = over(bg, fill.rgb, fill.a)
      const hoverFill = over(bg, fill.rgb, hover.a)
      const onFill = over(bg, accent.rgb, accentFill.a)
      assert.equal(chipFill(false, false, dark, grouped), hexOf(offFill), `${tag} 未选中的底`)
      assert.equal(chipFill(false, true, dark, grouped), hexOf(hoverFill), `${tag} 悬停的底`)
      assert.equal(chipFill(true, false, dark, grouped), hexOf(onFill), `${tag} 选中的底`)
      assert.equal(chipFill(true, true, dark, grouped), hexOf(onFill), `${tag} 选中时悬停不变`)
      assert.equal(chipRing(false, false, dark, grouped), hexOf(over(offFill, border.rgb, border.a / 2)), `${tag} 未选中的描边(0.5px = 一半)`)
      assert.equal(chipRing(false, true, dark, grouped), hexOf(over(hoverFill, label2.rgb, 0.5)), `${tag} 按下的描边`)
      assert.equal(chipRing(true, false, dark, grouped), hexOf(over(onFill, accent.rgb, 0.5)), `${tag} 选中的描边`)
      assert.equal(chipRing(true, true, dark, grouped), hexOf(over(onFill, accent.rgb, 0.5)), `${tag} 选中时按下不变`)
    }
  }
})

test('LOC-F3m chip 颜色: 浅色白卡那一组与 Windows 活的应用上量到的像素一致(误差不超过 1)', () => {
  assertNear(chipFill(false, false, false, false), MEASURED.light.off[0], '浅色 未选中的底')
  assertNear(chipRing(false, false, false, false), MEASURED.light.off[1], '浅色 未选中的描边')
  assertNear(chipFill(true, false, false, false), MEASURED.light.on[0], '浅色 选中的底')
  assertNear(chipRing(true, false, false, false), MEASURED.light.on[1], '浅色 选中的描边')
})

test('LOC-F3m chip 颜色: 深色白卡那一组与 Windows 活的应用上量到的像素一致(误差不超过 1)', () => {
  assertNear(chipFill(false, false, true, false), MEASURED.dark.off[0], '深色 未选中的底')
  assertNear(chipRing(false, false, true, false), MEASURED.dark.off[1], '深色 未选中的描边')
  assertNear(chipFill(true, false, true, false), MEASURED.dark.on[0], '深色 选中的底')
  assertNear(chipRing(true, false, true, false), MEASURED.dark.on[1], '深色 选中的描边')
})

test('LOC-F3m 模型下拉钮的底(Windows .pop-up, app.css L113-117): 平时 = bg-elevated, 悬停 = fill-secondary 浅染, 按下 = fill-primary 浅染, 都叠在钮自己的底上', () => {
  for (const [name, mark, dark] of THEMES) {
    const b = blockOf(mark)
    const card = colorOf(tok(b, 'hmh-bg-elevated'))
    const fill = colorOf(tok(b, 'hmh-fill-secondary'))
    const hover = colorOf(tok(b, 'hmh-fill-primary'))
    assert.equal(card.a, 1, `${name}: bg-elevated 是实色`)
    assert.equal(popupFill(false, false, dark), hexOf(card.rgb), `${name} 平时`)
    assert.equal(popupFill(true, false, dark), hexOf(over(card.rgb, fill.rgb, fill.a)), `${name} 悬停`)
    assert.equal(popupFill(false, true, dark), hexOf(over(card.rgb, fill.rgb, hover.a)), `${name} 按下`)
    assert.equal(popupFill(true, true, dark), hexOf(over(card.rgb, fill.rgb, hover.a)), `${name} 按着的时候不管悬停`)
    assert.match(popupFill(true, false, dark), /^#[0-9a-f]{6}$/, `${name}: 不透明的 7 位`)
  }
  // Windows 活的应用上量到的(setup-light / setup-dark 的 detected 图, 2026-12-17 复量): 钮内浅色 (255,255,255) · 深色 (44,44,46);
  //   描边浅色 (224,224,224) · 深色 (78,78,80) = border 令牌整 1 像素满色(0.5px 的 border 被渲染成 1px, 不像 chip 的 inset 阴影那样摊成一半)
  assert.deepEqual(rgbOf(popupFill(false, false, false)), [255, 255, 255], '浅色 钮内')
  assert.deepEqual(rgbOf(popupFill(false, false, true)), [44, 44, 46], '深色 钮内')
  // 悬停不是 chip 的那一档: chip 悬停 = fill-primary(10%), .pop-up 悬停 = fill-secondary(6%, 与 chip 平时同一个灰)
  assert.notEqual(popupFill(true, false, false), chipFill(false, true, false, false), '.pop-up 悬停 ≠ chip 悬停')
  assert.equal(popupFill(true, false, false), chipFill(false, false, false, false), '.pop-up 悬停 = chip 平时(白卡上)')
})

test('LOC-F3m chip 颜色: 输出都是 7 位的不透明 #rrggbb(半透明在这台平台上渲染不稳, 一律给等效的实色)', () => {
  for (const dark of [false, true]) {
    for (const grouped of [false, true]) {
      for (const a of [false, true]) {
        for (const b of [false, true]) {
          assert.match(chipFill(a, b, dark, grouped), /^#[0-9a-f]{6}$/)
          assert.match(chipRing(a, b, dark, grouped), /^#[0-9a-f]{6}$/)
        }
      }
    }
  }
})

test('LOC-F3m 菜单高度: 内边距 5 + 每行 22(Windows 两个模型的菜单实测 54 高)', () => {
  assert.deepEqual([modelMenuHeight(0), modelMenuHeight(1), modelMenuHeight(2), modelMenuHeight(18)], [10, 32, 54, 406])
})

test('LOC-F3m 菜单定位: 钮的左下方(间距 6);下方放不下且上方放得下 → 翻上;左右上下四边留 8 —— 与 placeMenuBelow 逐项相同', () => {
  let n = 0
  for (const left of [-20, 0, 300, 952, 1000, 1400]) {
    for (const top of [-5, 20, 300, 612, 650]) {
      for (const h of [32, 54, 200, 406]) {
        for (const vp of [[1160, 696], [800, 500]]) {
          const a = placeModelMenu(left, top, top + 28, 200, h, vp[0], vp[1])
          const b = placeMenuBelow(left, top, top + 28, 200, h, vp[0], vp[1])
          assert.deepEqual([a.left, a.top, a.above], [b.left, b.top, b.above], `left ${left} top ${top} h ${h} vp ${vp}`)
          n++
        }
      }
    }
  }
  assert.equal(n, 240, '扫过的组合数')
})

test('LOC-F3m 菜单定位: 高度上限 = min(下方剩余, 视口高的 60%)(Windows ui/Menu.tsx L195)', () => {
  // 识别成功那一刻的真实位置: 钮 [386,367,468,28] → 菜单顶 401(Windows 实测 401)
  const a = placeModelMenu(386, 367, 395, 200, 54, 1160, 696)
  assert.deepEqual([a.left, a.top, a.above, a.maxH], [386, 401, false, 696 - 8 - 401])
  // 靠上: 下方剩余够多 → 卡在视口高的 60%
  const b = placeModelMenu(386, 66, 94, 200, 54, 1160, 696)
  assert.deepEqual([b.top, b.maxH], [100, 696 * 0.6])
  // 靠下、列表长: 上方也放不下 → 留在下方并限高(下方剩余 354 < 视口高的 60%)
  const c = placeModelMenu(386, 300, 328, 200, 406, 1160, 696)
  assert.deepEqual([c.top, c.above, c.maxH], [334, false, 696 - 8 - 334])
  // 靠下、列表短: 上方放得下 → 翻上去, 上限跟着新位置
  const d = placeModelMenu(386, 612, 640, 200, 54, 1160, 696)
  assert.deepEqual([d.top, d.above, d.maxH], [612 - 6 - 54, true, Math.min(696 - 8 - (612 - 6 - 54), 696 * 0.6)])
  // 右边放不下 → 左移到离右缘 8
  assert.equal(placeModelMenu(1000, 66, 94, 200, 54, 1160, 696).left, 1160 - 8 - 200)
})

test('LOC-F3m 菜单滚动: 光标行在视野里不动;从下面出去 → 底对齐;从上面出去 → 顶对齐', () => {
  const maxH = 696 - 8 - 401     // 287
  assert.equal(modelMenuScroll(0, maxH, 0), 0)
  assert.equal(modelMenuScroll(11, maxH, 0), 0, '第 11 行的底 5 + 12 × 22 = 269 ≤ 287: 在视野里')
  assert.equal(modelMenuScroll(12, maxH, 0), 291 - maxH, '第 12 行的底 291 > 287 → 底对齐: 291 − 287 = 4')
  assert.equal(modelMenuScroll(40, maxH, 0), 5 + 41 * 22 - maxH)
  assert.equal(modelMenuScroll(40, maxH, 5 + 41 * 22 - maxH), 5 + 41 * 22 - maxH, '已经在视野里: 原样')
  assert.equal(modelMenuScroll(12, maxH, 400), 5 + 12 * 22, '第 12 行的顶 269 < 400 → 顶对齐到 269')
  assert.equal(modelMenuScroll(20, maxH, 300), 300, '第 20 行 [445, 467] 在 [300, 587] 里: 原样')
})

test('LOC-F3m 菜单定位: Windows 基准的规则原文没变(变了这里的数就得重算)', () => {
  const menu = lf(WIN + 'apps/desktop/renderer/src/ui/Menu.tsx')
  assert.ok(menu.includes('maxHeight: Math.min(placed.maxHeight, window.innerHeight * 0.6)'), 'Menu.tsx L195 的 60% 上限变了')
  const pos = lf(WIN + 'apps/desktop/renderer/src/ui/position.ts')
  assert.ok(pos.includes("export const DEFAULT_SIDE: Side = { align: 'start', side: 'bottom', offset: 6 };"), 'position.ts DEFAULT_SIDE 变了')
  assert.ok(pos.includes('const MARGIN = 8;'), 'position.ts MARGIN 变了')
  assert.ok(pos.includes('top + height > vp.height - MARGIN && anchor.top - o - height >= MARGIN'), 'position.ts 翻上的条件变了')
  const css = lf(WIN + 'apps/desktop/renderer/src/panels.css')
  assert.ok(css.includes('.setup-chip.on, .setup-chip.on:hover { background: var(--hmh-accent-fill); box-shadow: inset 0 0 0 0.5px var(--hmh-accent);'), 'panels.css 选中 chip 的规则变了')
  assert.ok(css.includes("  height: 24px; padding: 0 10px; border-radius: var(--hmh-radius-full); white-space: nowrap;"), 'panels.css chip 的尺寸变了')
  assert.ok(css.includes("background: var(--hmh-fill-secondary); box-shadow: inset 0 0 0 var(--hmh-stroke) var(--hmh-border);"), 'panels.css 未选中 chip 的底与描边变了')
})

test('LOC-F3m 菜单定位: 行高与内边距跟 Theme 的 Metrics 相等(菜单里画的是同一套数)', () => {
  const theme = lf(join(here, '..', 'entry', 'src', 'main', 'ets', 'theme', 'Theme.ets'))
  assert.ok(theme.includes('static readonly menuPad: number = 5'), 'Metrics.menuPad 应是 5')
  assert.ok(theme.includes('static readonly menuItemH: number = 22'), 'Metrics.menuItemH 应是 22')
})

test('LOC-F3m 菜单定位: 传给根层的那一包位置, 默认值都是「不限高、不高亮」', () => {
  const b = new ModelMenuBox()
  assert.deepEqual([b.left, b.top, b.maxH, b.naturalH, b.startAtFirst], [0, 0, 0, 0, false])
})

test('绑定: tests/provider-setup-view.ts 与 model/ProviderSetupView.ets 一字不差', () => {
  assert.equal(lf(join(here, 'provider-setup-view.ts')), lf(join(here, '..', 'entry', 'src', 'main', 'ets', 'model', 'ProviderSetupView.ets')))
})
