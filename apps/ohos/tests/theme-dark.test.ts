/**
 * O2-e 深色 token 不变量(蓝本 §2.1/§2.2/§2.4 的"深开鸿同义纯逻辑单测")
 *
 * Theme.ets 依赖 ArkTS 全局 AppStorage, 不能被 tsx 直接 import; 本测试**解析源码文本**:
 * 提取 darkVals() 内每条 `v.xxx = '#AARRGGBB'` 赋值, 断言深色一列的关键不变量,
 * 防止"深色 fill 退回黑 alpha / scrim 退回浅值 / 玻璃 tint 用浅色"这类回归(本棒修复的根因)。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const src = readFileSync(join(here, '../entry/src/main/ets/theme/Theme.ets'), 'utf8')

/** 提取某函数体内 `v.key = '#RRGGBB'` / `'#AARRGGBB'` 赋值(支持一行多条) */
function valsOf(fn: string): Record<string, string> {
  const start = src.indexOf('function ' + fn + '(): ThemeVals {')
  assert.ok(start >= 0, fn + ' 未找到')
  const end = src.indexOf('\n}', start)
  const body = src.slice(start, end)
  const out: Record<string, string> = {}
  for (const m of body.matchAll(/v\.(\w+)\s*=\s*'(#[0-9a-fA-F]{8}|#[0-9a-fA-F]{6})'/g)) {
    out[m[1]] = m[2]
  }
  return out
}

const dark = valsOf('darkVals')
/** 浅色基线: lightVals() = `return new ThemeVals()`, 值在类字段初值里 → 解析 `xxx: string = '#...'` */
function lightFromFields(): Record<string, string> {
  const start = src.indexOf('export class ThemeVals {'); const end = src.indexOf('\n}', start)
  const out: Record<string, string> = {}
  for (const m of src.slice(start, end).matchAll(/^\s*(\w+):\s*string\s*=\s*'(#[0-9a-fA-F]{6,8})'/gm)) out[m[1]] = m[2]
  return out
}
const light = lightFromFields()

/** 解析 '#AARRGGBB' → {a, r, g, b}; '#RRGGBB' 视为不透明 */
function rgba(hex: string): { a: number; r: number; g: number; b: number } {
  const h = hex.slice(1)
  if (h.length === 6) { return { a: 255, r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) } }
  return { a: parseInt(h.slice(0, 2), 16), r: parseInt(h.slice(2, 4), 16), g: parseInt(h.slice(4, 6), 16), b: parseInt(h.slice(6, 8), 16) }
}

test('darkVals: 填充 fill* 必须是白色 alpha(深色 hover/按下不能用黑 alpha)', () => {
  for (const k of ['fillTertiary', 'fillSecondary', 'fillPrimary']) {
    const c = rgba(dark[k])
    assert.equal(c.r, 255, k + ' 深色应为白'); assert.equal(c.g, 255, k); assert.equal(c.b, 255, k)
    assert.ok(c.a > 0 && c.a < 255, k + ' 深色应半透明: ' + dark[k])
  }
  // 阶梯: tertiary(8%) < secondary(12%) < primary(18%)  → 20 / 31 / 46
  assert.ok(rgba(dark.fillTertiary).a < rgba(dark.fillSecondary).a && rgba(dark.fillSecondary).a < rgba(dark.fillPrimary).a)
})

test('darkVals: 分隔线 separator / border 为白色 alpha(深色发丝线)', () => {
  for (const k of ['separator', 'border', 'border2']) {
    const c = rgba(dark[k])
    assert.equal(c.r, 255, k); assert.equal(c.g, 255, k); assert.equal(c.b, 255, k)
    assert.ok(c.a > 0 && c.a < 255, k)
  }
})

test('darkVals: 遮罩 bgScrim / bgScrimStrong 必须是黑色 alpha 且比浅色更重', () => {
  for (const k of ['bgScrim', 'bgScrimStrong']) {
    const c = rgba(dark[k])
    assert.equal(c.r, 0, k); assert.equal(c.g, 0, k); assert.equal(c.b, 0, k)
    assert.ok(rgba(dark[k]).a > rgba(light[k]).a, k + ' 深色遮罩应比浅色更重')
  }
  // 蓝本 §2.2: 深 40% / 60% → 0x66 / 0x99
  assert.equal(dark.bgScrim.toLowerCase(), '#66000000')
  assert.equal(dark.bgScrimStrong.toLowerCase(), '#99000000')
})

test('darkVals: 玻璃 tint 必须是深色 rgb(40 40 42)/rgb(44 44 46), 侧栏比工具栏更实', () => {
  // Windows tokens.css(§1-J O3-12 对齐): --hmh-bg-glass 深 = rgb(40 40 42 / 82%); --hmh-bg-glass-sidebar 深 = rgb(44 44 46 / 88%)
  const g = rgba(dark.bgGlass), s = rgba(dark.bgGlassSidebar)
  assert.deepEqual([g.r, g.g, g.b], [40, 40, 42], 'bgGlass 深色 rgb')
  assert.deepEqual([s.r, s.g, s.b], [44, 44, 46], 'bgGlassSidebar 深色 rgb')
  assert.ok(Math.abs(g.a - Math.round(255 * 0.82)) <= 1, 'bgGlass 82% (tokens.css 深色玻璃)')
  assert.ok(Math.abs(s.a - Math.round(255 * 0.88)) <= 1, 'bgGlassSidebar 88% (tokens.css 深色玻璃侧栏)')
  assert.ok(s.a > g.a, '侧栏玻璃应比工具栏更实(HIG: sidebars more opaque)')
  // 不透明回退必须为深色实底(减少透明度时不出浅块)
  assert.equal(dark.bgGlassSolid.toLowerCase(), '#29292b')
})

test('darkVals: 表面 bg* 全深, 文字 label 全白, 占位符 label3 为白 32%', () => {
  for (const k of ['bgWindow', 'bgElevated', 'bgGrouped', 'bgGroupedCell', 'bgGlassSolid']) {
    const c = rgba(dark[k])
    assert.ok(c.r < 64 && c.g < 64 && c.b < 64, k + ' 深色表面应为深色: ' + dark[k])
    assert.equal(c.a, 255, k + ' 表面必须不透明(蓝本 §2.2 内容层不透明)')
  }
  for (const k of ['label', 'text']) {
    assert.equal(dark[k].toLowerCase(), '#ffffff', k + ' 深色主文字应为白')
  }
  const l3 = rgba(dark.label3)
  assert.deepEqual([l3.r, l3.g, l3.b], [255, 255, 255], 'label3 深色应为白 alpha(非深色实值)')
  assert.ok(Math.abs(l3.a - Math.round(255 * 0.32)) <= 1, 'label3 深色 32%')
})

test('darkVals: 次文字 label2/text2 在深色表面上对比度 ≥ 4.5:1(蓝本 §2.4 硬性门)', () => {
  function lum(hex: string): number {
    const c = rgba(hex)
    const f = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4) }
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b)
  }
  function ratio(a: string, b: string): number { const la = lum(a), lb = lum(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05) }
  for (const fg of ['label', 'label2', 'text']) {
    for (const bg of ['bgWindow', 'bgElevated', 'bgGrouped', 'bgGroupedCell', 'bgGlassSolid']) {
      assert.ok(ratio(dark[fg], dark[bg]) >= 4.5, fg + ' on ' + bg + ' = ' + ratio(dark[fg], dark[bg]).toFixed(2))
    }
  }
  // 文字变体(蓝本 §2.3 "浅色下系统色当小字对比度不足, 须用 -text 变体"): 深色下 -text 变体取系统色本身,
  // 在 bgWindow 上 ≥4.5; 在 bgGroupedCell(#2c2c2e 更亮)上 Apple 系统红 #ff453a 仅 4.09:1 —— 与蓝本
  // "白字蓝底 4.0:1 惯例豁免"同级, **如实登记为蓝本豁免**, 门放 4.0, 但仍不得低于 4.0。
  for (const fg of ['accentText', 'greenText', 'orangeText', 'redText', 'purpleText', 'indigoText', 'tealText', 'grayText']) {
    assert.ok(ratio(dark[fg], dark.bgWindow) >= 4.5, fg + ' on bgWindow = ' + ratio(dark[fg], dark.bgWindow).toFixed(2))
    assert.ok(ratio(dark[fg], dark.bgGroupedCell) >= 4.0, fg + ' on bgGroupedCell = ' + ratio(dark[fg], dark.bgGroupedCell).toFixed(2) + '(豁免门 4.0)')
  }
})

test('消费端: 所有读 Th.c 的 @Component 必须声明 themeRev(深色即时重绘的根因修复, 防回归)', () => {
  const root = join(here, '../entry/src/main/ets')
  const walk = (d: string): string[] => {
    const out: string[] = []
    for (const e of readdirSafe(d)) {
      const p = join(d, e)
      if (isDir(p)) { if (!/node_modules|oh_modules|build/.test(e)) out.push(...walk(p)) } else if (p.endsWith('.ets')) out.push(p)
    }
    return out
  }
  const files = walk(root)
  assert.ok(files.length > 10, '应扫到 ets 文件')
  for (const f of files) {
    const t = readFileSync(f, 'utf8')
    if (!/struct\s+\w+\s*\{/.test(t) || !/Th\.c\./.test(t)) continue
    // 每个 struct 块: 读 Th.c 的必须声明 themeRev, 且 build()/@Builder 内至少读一次 this.themeRev
    const structs = t.split(/^(\s*(?:export\s+)?struct\s+\w+\s*\{)/m)
    for (let i = 1; i < structs.length; i += 2) {
      const head = structs[i], body = structs[i + 1]
      if (!/Th\.c\./.test(body)) continue
      const name = (head.match(/struct\s+(\w+)/) ?? [])[1]
      assert.ok(/@StorageProp\(['"]themeRev['"]\)|@StorageLink\(['"]themeRev['"]\)/.test(body), name + '(' + f.split(/[\\/]/).pop() + ') 读 Th.c 但未声明 themeRev')
      assert.ok(/this\.themeRev/.test(body), name + '(' + f.split(/[\\/]/).pop() + ') 声明了 themeRev 但 build 未引用(V1 不建立依赖)')
    }
  }
})

import { readdirSync, statSync } from 'node:fs'
function readdirSafe(d: string): string[] { return readdirSync(d) }
function isDir(p: string): boolean { return statSync(p).isDirectory() }

/* ---------- v7 FIX-4: 审查修正的静态不变量(解析源码文本, 只增不减) ---------- */

const menuSrc = readFileSync(join(here, '../entry/src/main/ets/components/Menu.ets'), 'utf8')
const idxSrc = readFileSync(join(here, '../entry/src/main/ets/pages/Index.ets'), 'utf8')
const eaSrc = readFileSync(join(here, '../entry/src/main/ets/entryability/EntryAbility.ets'), 'utf8')

test('FIX-4(3): AppMenu 标题行 = Windows ui.css .menu-label(无图标槽 / padding 4,8,3,8 / subhead 11 / semibold / label2)', () => {
  assert.ok(/isLabel:\s*boolean\s*=\s*false/.test(menuSrc), 'MenuItem.isLabel 字段')
  // 标题分支必须在普通行(Row({space:7}) = Windows ui.css .menu-item gap 7, O3-6 由 8 改 7) + 16 图标槽之前, 且不渲染图标槽
  const lblAt = menuSrc.indexOf('if (m.isLabel) {')
  const rowAt = menuSrc.indexOf('Row({ space: 7 }) {')
  assert.ok(lblAt > 0 && rowAt > lblAt, '标题分支在前, 普通行在后')
  // O3-6 F1 菜单外观: 项高 22 / 圆角 5 / 子菜单 140ms(Windows Menu.tsx L74 SUB_OPEN_DELAY_MS=140)
  const thSrcForMenu = readFileSync(join(here, '../entry/src/main/ets/theme/Theme.ets'), 'utf8')
  assert.ok(/menuItemH:\s*number\s*=\s*22\b/.test(thSrcForMenu), 'menuItemH = 22(Windows .menu-item h=control-h-sm)')
  assert.ok(/menuItemRadius:\s*number\s*=\s*5\b/.test(thSrcForMenu), 'menuItemRadius = 5(Windows .menu-item radius 5)')
  assert.ok(/SUB_OPEN_DELAY_MS\s*=\s*140/.test(menuSrc), '子菜单悬停延迟 140ms')
  const lblBody = menuSrc.slice(lblAt, rowAt)
  assert.ok(!/LucideIcon/.test(lblBody), '标题行不渲染图标槽')
  // O3-17 尺寸对齐: Windows ws 菜单导出 标题文字 y55 h14 → 首项 y72 = 标题行 17 高(= lineHeight 14 + bottom 3); 上留白 4 由菜单 pad 5 承担(FIX-4 的 4/8/3/8 让首项落到 75, Δy3)
  assert.ok(/\.margin\(\{ left: 8, bottom: 3 \}\)/.test(lblBody), 'margin 8/3(O3-17: 外框 = Windows 内容框 157)')
  assert.ok(/\.alignSelf\(ItemAlign\.Start\)/.test(lblBody), '标题 Text 靠左(Column 默认居中)')
  assert.ok(/\.lineHeight\(14\)/.test(lblBody), '标题行 lineHeight 14(O3-17)')
  assert.ok(/m\.isLabel \? 17 : Metrics\.menuItemH/.test(menuSrc), 'rowH 标题 17(O3-17)')
  // O3-17: c8a3fb3 把「分隔线条目不渲染行」写成 separatorAbove 即跳过 → 吞掉 Sidebar.ctxItems 带 label 的「归档」项(会话菜单 4 项对 Windows 5 项)。只有 label 空的独立分隔线条目才不渲染行。
  assert.ok(/isSepRow\(m: MenuItem\): boolean \{\s*return m\.separatorAbove && m\.label === ''/.test(menuSrc), 'isSepRow = separatorAbove && label 空(O3-17)')
  assert.ok(/if \(this\.isSepRow\(m\)\) \{\s*\/\/ no row for the separator item itself/.test(menuSrc), '独立分隔线条目不渲染行; 带 label 的 separatorAbove 项照常渲染')
  assert.ok(/Metrics\.fontSubhead/.test(lblBody) && /\.fontWeight\(600\)/.test(lblBody), 'subhead 11 + semibold')
  assert.ok(/this\.tc\(Th\.c\.label2\)/.test(lblBody), 'label-secondary + tc() 主题出口')
  // 侧栏工作区菜单标题项必须置 isLabel
  assert.ok(/const head = this\.mk\('ws-head'[\s\S]{0,120}isLabel = true/.test(idxSrc), 'ws-head 置 isLabel=true')

  // 侧栏工作区菜单(第二个消费方, O3-3)同样必须置 isLabel —— 否则该菜单标题仍按普通行缩进 44px
  const sideSrc = readFileSync(join(here, '../entry/src/main/ets/pages/Sidebar.ets'), 'utf8')
  assert.ok(/if \(e\.kind === 'label'\) \{ m\.disabled = true; m\.isLabel = true \}/.test(sideSrc), 'Sidebar.wsSideItems label 行置 isLabel=true')
})

test('FIX-4(2): 外观偏好 → setColorMode 钩子(dark→DARK / light→LIGHT / system→NOT_SET), 且 apply 末尾必调', () => {
  assert.ok(/static onColorMode: \(\(pref: string\) => void\) \| null = null/.test(src), 'Th.onColorMode 钩子声明')
  const applyAt = src.indexOf('static apply(pref: string): void {')
  const applyEnd = src.indexOf('\n  }', applyAt)
  const applyBody = src.slice(applyAt, applyEnd)
  assert.ok(/Th\.onColorMode !== null/.test(applyBody) && /Th\.onColorMode\(pref\)/.test(applyBody), 'apply() 末尾回调钩子')
  assert.ok(/Th\.onColorMode = \(pref: string\): void => \{/.test(eaSrc), 'EntryAbility 注册钩子')
  assert.ok(/getApplicationContext\(\)\.setColorMode|appCtx\.setColorMode\(cm\)/.test(eaSrc), '调用 applicationContext.setColorMode')
  for (const k of ['COLOR_MODE_DARK', 'COLOR_MODE_LIGHT', 'COLOR_MODE_NOT_SET']) assert.ok(eaSrc.includes(k), k)
  // 回环防护不变量: onSystemColorMode 只在 themePref==='system' 时 setDark(显式 light/dark 不被 setColorMode 触发的系统回调改写)
  const sysAt = src.indexOf('static onSystemColorMode(sysDark: boolean): void {')
  const sysEnd = src.indexOf('\n  }', sysAt)
  const sysBody = src.slice(sysAt, sysEnd)
  assert.ok(/themePref'\) === 'system'/.test(sysBody), 'onSystemColorMode 仅 system 偏好生效')
  assert.equal((sysBody.match(/Th\.setDark\(/g) ?? []).length, 1, 'setDark 仅在该条件分支内')
})
