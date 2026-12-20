/**
 * FIX-25 浮层材质随档位切换 —— 源码锁 + Windows 孪生单测。
 *
 * Theme.ets 依赖 ArkTS 全局 AppStorage,不能被 tsx 直接 import;本测试**解析源码文本**:
 *  1. 锁 `glassFloat()` 的两条分支: 「减少透明度」开 → bgGlassSolid;关 → bgGlass(与 Menu 的 glass() 同源)。
 *  2. 孪生: 与 Windows `packages/ui-tokens/src/tokens.css` 的 `--hmh-glass-float` 两档逐值比对
 *     (acrylic 档 = --hmh-bg-glass;其余档 = --hmh-bg-glass-solid)。Windows 源码只读,缺失时跳过孪生部分。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const src = readFileSync(join(here, '../entry/src/main/ets/theme/Theme.ets'), 'utf8')

/** Windows 基准(只读): 仓库根的兄弟工作树,或环境变量显式指定 */
const WIN_TOKENS = process.env.HMH_WIN_TOKENS ?? join(here, '../../../../hmh-desktop-wtA7/packages/ui-tokens/src/tokens.css')

/** 取静态方法体(从 `static name(` 到配对的 `}`) */
function staticBody(name: string): string {
  const start = src.indexOf('static ' + name + '(')
  assert.ok(start >= 0, name + ' 未找到')
  let depth = 0
  let i = src.indexOf('{', start)
  for (; i < src.length; i++) {
    if (src[i] === '{') { depth++ }
    if (src[i] === '}') { depth--; if (depth === 0) { break } }
  }
  return src.slice(start, i + 1).replace(/\r?\n/g, '\n')
}

/** 浅色基线值: ThemeVals 类字段初值 `xxx: string = '#...'`;深色值: darkVals() 内 `v.xxx = '#...'` */
function lightVals(): Record<string, string> {
  const start = src.indexOf('export class ThemeVals {'); const end = src.indexOf('\n}', start)
  const out: Record<string, string> = {}
  for (const m of src.slice(start, end).matchAll(/^\s*(\w+):\s*string\s*=\s*'(#[0-9a-fA-F]{6,8})'/gm)) out[m[1]] = m[2]
  return out
}
function darkVals(): Record<string, string> {
  const start = src.indexOf('function darkVals(): ThemeVals {')
  const end = src.indexOf('\n}', start)
  const out: Record<string, string> = {}
  for (const m of src.slice(start, end).matchAll(/v\.(\w+)\s*=\s*'(#[0-9a-fA-F]{6,8})'/g)) out[m[1]] = m[2]
  return out
}

/** '#AARRGGBB' → [a, r, g, b](0-255);'#RRGGBB' 视为不透明 */
function rgba(hex: string): number[] {
  const h = hex.slice(1)
  if (h.length === 6) { return [255, parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)] }
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), parseInt(h.slice(6, 8), 16)]
}

/** 'rgb(R G B / A%)' | 'rgb(R G B)' | '#RRGGBB' → [a, r, g, b];通道顺序与 ArkTS #AARRGGBB 对齐 */
function parseCssColor(v: string): number[] {
  const m = v.match(/^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+)%\s*)?\)$/)
  if (m) { return [Math.round(Number(m[4] ?? 100) * 2.55), Number(m[1]), Number(m[2]), Number(m[3])] }
  if (/^#[0-9a-fA-F]{6}$/.test(v)) { return rgba(v) }
  throw new Error('无法解析颜色: ' + v)
}

/** tokens.css: 取 `:root{}` 基础块与 `:root[data-material='acrylic']` 块里各变量的最终值(已展开 var()) */
function cssVars(block: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const m of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim()
  return out
}
function resolve(vars: Record<string, string>, name: string, depth: number = 0): string {
  const v = vars[name]
  assert.ok(v, 'tokens.css 缺少 ' + name)
  const m = v.match(/^var\((--[\w-]+)\)$/)
  return m && depth < 8 ? resolve(vars, m[1], depth + 1) : v
}

const glassFloat = staticBody('glassFloat')
const glass = staticBody('glass')

test('FIX-25 glassFloat(): 「减少透明度」开 → bgGlassSolid(不透明回退,与 glass() 同一出口)', () => {
  assert.match(glassFloat, /if \(Th\.reduceTransparency\) \{\s*return Th\.c\.bgGlassSolid\s*\}/, '开档必须返回 Th.c.bgGlassSolid')
  assert.match(glass, /if \(Th\.reduceTransparency\) \{\s*return Th\.c\.bgGlassSolid\s*\}/, 'glass() 开档出口被改动,两者必须同步')
})

test('FIX-25 glassFloat(): 「减少透明度」关 → bgGlass(与 Menu 同档玻璃色,不再恒实色)', () => {
  assert.match(glassFloat, /return Th\.c\.bgGlass\s*\}?\s*$/, '关档必须返回 Th.c.bgGlass')
  assert.doesNotMatch(glassFloat.replace(/if \(Th\.reduceTransparency\) \{[^}]*\}/, ''), /bgGlassSolid/, '关档分支不得再出现 bgGlassSolid')
  assert.match(glass, /return sidebar \? Th\.c\.bgGlassSidebar : Th\.c\.bgGlass/, 'Menu 的 glass() 关档出口 = bgGlass,浮层必须与之同源')
})

test('FIX-25 浮层两档均走 setReduceTransparency 链路(不另写材质判断)', () => {
  // glassFloat() 内不读 AppStorage / preferences / 系统设置,只读 Th.reduceTransparency
  const body = glassFloat.slice(glassFloat.indexOf('{'))
  assert.equal((body.match(/Th\.reduceTransparency/g) ?? []).length, 1, '只允许一处 Th.reduceTransparency 判断')
  assert.doesNotMatch(body, /AppStorage|preferences|getSystemService|reduceTransparencySystem/, '浮层不得绕过 Th.reduceTransparency 另写材质判断')
  const setter = staticBody('setReduceTransparency')
  assert.match(setter, /Th\.reduceTransparency = on/, 'setReduceTransparency 必须写静态标志')
  assert.match(setter, /transRev/, 'setReduceTransparency 必须推进 transRev 以触发重渲染')
})

test('FIX-25 孪生: 两档 glassFloat 与 Windows tokens.css --hmh-glass-float 逐值一致(浅色 + 深色)', { skip: !existsSync(WIN_TOKENS) ? 'Windows 基准 tokens.css 不在 ' + WIN_TOKENS : false }, () => {
  const css = readFileSync(WIN_TOKENS, 'utf8')
  const rootStart = css.indexOf(':root {')
  const rootEnd = css.indexOf('\n}', rootStart)
  const rootVars = cssVars(css.slice(rootStart, rootEnd))
  // 深色块 :root[data-theme='dark'] { … }
  const darkStart = css.search(/:root\[data-theme='dark'\]\s*\{/)
  assert.ok(darkStart >= 0, "tokens.css 缺少 :root[data-theme='dark'] 块")
  const darkEnd = css.indexOf('\n}', darkStart)
  const darkVars = { ...rootVars, ...cssVars(css.slice(darkStart, darkEnd)) }
  const acrylicStart = css.indexOf(":root[data-material='acrylic'] {")
  assert.ok(acrylicStart >= 0, "tokens.css 缺少 :root[data-material='acrylic'] 块")
  const acrylicEnd = css.indexOf('\n}', acrylicStart)
  const acrylicVars = cssVars(css.slice(acrylicStart, acrylicEnd))
  assert.equal(acrylicVars['--hmh-glass-float'], 'var(--hmh-bg-glass)', 'Windows 亚克力档 float 必须指向 --hmh-bg-glass')

  const light = lightVals()
  const dark = darkVals()
  for (const [themeName, ohos, vars] of [['light', light, rootVars], ['dark', dark, darkVars]] as const) {
    const winSolid = parseCssColor(resolve(vars, '--hmh-bg-glass-solid'))
    const winGlass = parseCssColor(resolve(vars, '--hmh-bg-glass'))
    assert.deepEqual(rgba(ohos.bgGlassSolid), winSolid, themeName + ' 不透明档 bgGlassSolid 与 Windows --hmh-bg-glass-solid 不一致')
    assert.deepEqual(rgba(ohos.bgGlass), winGlass, themeName + ' 玻璃档 bgGlass 与 Windows --hmh-bg-glass 不一致')
    assert.equal(acrylicVars['--hmh-glass-bar'], 'var(--hmh-bg-glass)', 'Windows 亚克力档 bar/side/float 一档一起切(bar)')
    assert.equal(acrylicVars['--hmh-glass-side'], 'var(--hmh-bg-glass-sidebar)', 'Windows 亚克力档 side')
  }
})

test('FIX-41 D 玻璃浮层描边令牌 glassStroke: 深浅值不变 + 四个消费点不再写死色', () => {
  // 令牌值 = 改前写死的字面值(色值不变,只是不再写死)
  assert.equal(lightVals().glassStroke, '#1a000000', '浅色 glassStroke 应为 10% 黑')
  assert.equal(darkVals().glassStroke, '#1affffff', '深色 glassStroke 应为 10% 白')
  // Windows 孪生: 玻璃浮层(.menu / .palette)没有独立描边 token, 边 = --hmh-glass-highlight(内 1px 白);深开鸿玻璃叠透明底需等价暗描边 → 自拟令牌,不与 Windows 数值比对
  const wt = existsSync(WIN_TOKENS) ? readFileSync(WIN_TOKENS, 'utf8') : ''
  if (wt) {
    assert.doesNotMatch(wt, /--hmh-glass-stroke\s*:/, 'Windows 若新增 glass-stroke token, 本测试需改为逐值比对')
    assert.match(wt, /--hmh-glass-highlight:\s*inset 0 1px 0 rgb\(255 255 255 \/ 50%\)/, 'Windows 浅色玻璃层高光环')
  }
  const root = join(here, '../entry/src/main/ets/components')
  for (const f of ['CmdkPanels.ets', 'Toast.ets', 'Tooltip.ets']) {
    const s = readFileSync(join(root, f), 'utf8')
    assert.doesNotMatch(s, /color:\s*(Th\.isDark\s*\?\s*)?'#1a(000000|ffffff)'/, f + ' 不得再写死玻璃层描边色')
    assert.match(s, /color:\s*this\.tc\(Th\.c\.glassStroke\)/, f + ' 玻璃层描边应走 this.tc(Th.c.glassStroke)(themeRev 响应)')
  }
})
