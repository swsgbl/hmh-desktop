// FIX-29 回归: 会话行尾钮宽度随悬停/长按切换(Windows app.css L255-258)。
//   平时 .session-export width:0 + 浏览器默认内边距 → 12 透明占位(尾部 52, 行按钮 190);
//   :hover / :focus-within → width:22 (尾部 92, 行按钮 150), .session-time display:none。
// 结构用源码正则锁定: KaihongOS uinput 无 hover, 悬停稳态取证不了(平台约束)。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const src = readFileSync(join(here, '..', 'entry', 'src', 'main', 'ets', 'components', 'SessionRowItem.ets'), 'utf8')

test('FIX-29: 4 tail buttons are 22 wide while hovered/held and 12 otherwise (app.css L257 width:22)', () => {
  const wide = src.match(/\? 22 : 12\)\.height\(22\)\.borderRadius\(5\)/g) || []
  assert.equal(wide.length, 4, 'star/download/archive/trash must all switch 22 <-> 12')
  // 没有残留的固定宽度尾钮
  assert.ok(!/\.width\(12\)\.height\(22\)\.borderRadius\(5\)/.test(src), 'no fixed 12-wide tail button')
  assert.ok(!/\.width\(22\)\.height\(22\)\.borderRadius\(5\)/.test(src), 'no fixed 22-wide tail button')
})

test('FIX-29: tail row is 92 while hovered/held (= 1 + 4x22 + 3x1) and 52 otherwise (= 1 + 4x12 + 3x1)', () => {
  const m = src.match(/\.width\(\(this\.hovered \|\| this\.held\) \? 92 : 52\)\s*\n\s*\.height\(22\)\s*\n\s*\.padding\(\{ left: 1 \}\)/)
  assert.ok(m, 'tail row width must switch 92 <-> 52, followed by height 22 + padding left 1')
  assert.equal(1 + 4 * 22 + 3 * 1, 92)
  assert.equal(1 + 4 * 12 + 3 * 1, 52)
  // 行按钮 layoutWeight(1) 吃剩余宽度: 外层 242 → 150 / 190
  assert.ok(/\.layoutWeight\(1\)\s*\n\s*\.height\('100%'\)/.test(src), 'session-item must stay flex:1 (layoutWeight 1)')
})

test('FIX-29: time is hidden while hovered/held (app.css L258 .session-row:hover .session-time display:none)', () => {
  const m = src.match(/if \(this\.hovered \|\| this\.held\) \{\s*\n(?:[^\n]*\n)*?\s*\} else if \(this\.running\) \{/)
  assert.ok(m, 'first branch of the right slot must be hovered||held with no time text inside')
  // 悬停分支体内不得出现时间 Text
  const body = m[0]
  const lines = body.split(/\r?\n/).slice(1, -1).map(l => l.trim()).filter(l => l !== '' && !l.startsWith('//'))
  assert.deepEqual(lines, [], 'hover branch must render nothing (time hidden), only comments allowed')
})

test('FIX-29: tail buttons are transparent and do not take touches unless hovered/held', () => {
  const op = src.match(/\.opacity\(\(this\.hovered \|\| this\.held\) \? 1 : 0\)/g) || []
  assert.equal(op.length, 4, 'all 4 tail buttons toggle opacity on hovered||held')
  assert.ok(/\.hitTestBehavior\(\(this\.hovered \|\| this\.held\) \? HitTestMode\.Default : HitTestMode\.None\)/.test(src))
})
