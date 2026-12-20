// FIX-33 回归: ①侧栏会话列表顶对齐 + 水平对齐(Windows app.css L238 .session-list padding 4px 6px, L241 .session-row margin-left 10)
//   ②代码块拷贝钮平时 opacity 0 点不到, 悬停代码块 / 钮获焦才显现(Windows stream.css L40-50); 节点与 id 常驻
//   ③parity-bounds 侧栏豁免收窄: 组标题「N 个会话」不豁免, 会话行只豁免 Δy
// 结构用源码正则锁定; 真机坐标见 RESUME FIX-33(演示态 dump: 组标题 [6,130,252,24], 三行 y 154/182/210)。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { EXEMPT, exemptReason } from '../../../scripts/parity-bounds.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const ets = (p: string) => readFileSync(join(here, '..', 'entry', 'src', 'main', 'ets', ...p.split('/')), 'utf8')
const sidebar = ets('pages/Sidebar.ets')
const code = ets('components/stream/CodeBlock.ets')

test('FIX-33: 会话列表 Scroll 对齐顶部(.align Top), 左右内边距 6(= app.css L238 padding 4px 6px)', () => {
  const m = sidebar.match(/Scroll\(this\.scroller\) \{[\s\S]*?\n\s*\}\s*\n\s*\.layoutWeight\(1\)[\s\S]*?\n\s*\}\s*\n\s*\}/)
  assert.ok(m, 'session list Scroll block')
  const tail = m[0]
  assert.match(tail, /\.padding\(\{ left: 6, right: 6 \}\)/, 'Scroll padding left/right 6')
  assert.match(tail, /\.align\(Alignment\.Top\)/, 'Scroll align Top: 内容矮时也贴顶(旧: 被 Scroll 居中, 组标题低 221px)')
})

test('FIX-33: 内层 Column 左起排布(alignItems Start), 不把超宽子节点整体居中(FIX-29 行 x17 的真因)', () => {
  const m = sidebar.match(/Scroll\(this\.scroller\) \{\s*\n\s*Column\(\{ space: 0 \}\) \{[\s\S]*?\n\s*\}\s*\n\s*\.width\('100%'\)\s*\n\s*\/\/[^\n]*\n\s*\.alignItems\(HorizontalAlign\.Start\)\s*\n\s*\}\s*\n\s*\.layoutWeight\(1\)/)
  assert.ok(m, 'inner Column closes with width 100% + alignItems(Start), then Scroll layoutWeight(1)')
  // 内边距只在 Scroll 上: Scroll 块里 padding 6 只出现一次(列自身不再加左右内边距, 否则 x 会变 14)
  assert.equal((m[0].match(/\.padding\(\{ left: 6, right: 6 \}\)/g) || []).length, 1, 'exactly one padding 6 on the Scroll')
})

test('FIX-33: 拷贝钮平时 opacity 0 + 不吃命中, 悬停代码块 / 钮获焦 → 1 可点; 过渡 dur-fast(= Windows --hmh-dur-fast)', () => {
  assert.match(code, /@State hovered: boolean = false/, 'hover state')
  assert.match(code, /@State focused: boolean = false/, 'focus state')
  assert.match(code, /return this\.hovered \|\| this\.focused/, 'shown = hovered || focused')
  assert.match(code, /\.opacity\(this\.shown\(\) \? 1 : 0\)/, 'opacity follows shown()')
  assert.match(code, /\.hitTestBehavior\(this\.shown\(\) \? HitTestMode\.Default : HitTestMode\.None\)/, 'hidden button takes no touches')
  assert.match(code, /\.animation\(\{ duration: Th\.dur\(Motion\.fast\), curve: Motion\.ease \}\)/, 'transition uses Motion.fast')
  assert.match(code, /\.focusable\(true\)\s*\n\s*\.onFocus\(\(\) => \{ this\.focused = true \}\)\s*\n\s*\.onBlur\(\(\) => \{ this\.focused = false \}\)/, 'focus-visible equivalent')
  assert.match(code, /\.onHover\(\(h: boolean\) => \{ this\.hovered = h \}\)/, 'whole code block is the hover region')
  // 节点与导出 id 常驻; 位置尺寸不变(top 6 / right 6 / 24×24 / r6)
  assert.match(code, /\.id\('tip-code-copy'\)/, 'export id kept')
  assert.match(code, /\.width\(24\)\s*\n\s*\.height\(24\)[\s\S]*?\.borderRadius\(Metrics\.radiusSm\)/, 'size 24×24 r6 (radiusSm) unchanged')
  assert.match(code, /\.margin\(\{ top: 6, right: 6 \}\)/, 'position top 6 / right 6 unchanged')
  assert.ok(!/常显/.test(code), 'no "常显" (always-visible) comment left')
})

test('FIX-33: parity-bounds 侧栏豁免收窄 —— 组标题「N 个会话」不再豁免; 会话行只豁免 Δy, x/宽/高超差必须报', () => {
  assert.ok(!EXEMPT.some((e) => /个会话/.test(e.re.source) && typeof e.when !== 'function'), 'ungated group-header exemption removed (the only 个会话 mention is the negative lookahead inside the gated session-row rule)')
  const row = EXEMPT.find((e) => e.re.source.startsWith('^region=sidebar \\[button\\] (新会话|演示|demo|New session|Demo)'))
  assert.ok(row && typeof row.when === 'function', 'session-row exemption is gated by a geometric predicate')
  const mk = (ox: number, oy: number, ow: number) => ({ w: { role: 'button', bounds: [16, 154, 190, 28] }, o: { bounds: [ox, oy, ow, 28] }, d: { dx: ox - 16, dy: oy - 154, dw: ow - 190, dh: 0, fields: 'xywh' } })
  assert.ok(row.when(mk(16, 403, 190)), 'pure Δy shift → exempt')
  assert.equal(row.when(mk(13, 403, 248)), false, 'x/width off → not exempt')
  assert.equal(row.when({ ...mk(16, 403, 190), o: { bounds: [16, 403, 190, 22] }, d: { dx: 0, dy: 249, dw: 0, dh: -6, fields: 'xywh' } }), false, 'height off → not exempt')
  // 组标题真比: FIX-33 前的「居中」真差(Δy 221)必须落到 diffs 且无豁免理由
  const grp = { w: { role: 'button', bounds: [6, 130, 252, 24] }, o: { bounds: [8, 351, 248, 24] }, d: { dx: 2, dy: 221, dw: -4, dh: 0, fields: 'xywh' } }
  assert.equal(exemptReason('region=sidebar [button] demo 1 个会话  win [6,130,252,24] ohos [8,351,248,24] Δx2 Δy221 Δw-4 Δh0', grp), '')
})
