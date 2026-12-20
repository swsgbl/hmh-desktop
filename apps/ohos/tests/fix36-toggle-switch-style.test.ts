// FIX-36: 通用页两个开关 switchStyle(圆钮 20 / 关闭态轨道 fillSecondary / 轨道圆角) + 许可行起点(三角贴左 x306, 文字 x321)
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const page = readFileSync(new URL('../entry/src/main/ets/pages/SettingsPage.ets', import.meta.url), 'utf8')
const theme = readFileSync(new URL('../entry/src/main/ets/theme/Theme.ets', import.meta.url), 'utf8')

test('FIX-36 Metrics.toggleKnob = 20 (Windows app.css L103-106 圆钮 20x20)', () => {
  assert.ok(/static readonly toggleKnob: number = 20\b/.test(theme), 'Metrics.toggleKnob 应为 20')
})

test('FIX-36 两个通用开关都挂 switchStyle: pointRadius=10 / unselectedColor=fillSecondary / trackBorderRadius=toggleH/2', () => {
  const re = /\.switchStyle\(\{[\s\S]*?pointRadius: Metrics\.toggleKnob \/ 2[\s\S]*?unselectedColor: this\.tc\(Th\.c\.fillSecondary\)[\s\S]*?trackBorderRadius: Metrics\.toggleH \/ 2[\s\S]*?\}\)/g
  const hits = page.match(re) || []
  assert.equal(hits.length, 2, '应恰好两个 switchStyle(减弱劲效 / 减少透明度)')
  // 任务书要求保留的旧属性一个不少
  for (const id of ['pr-switch-set.reduceMotion', 'pr-switch-set.reduceTransparency']) {
    const at = page.indexOf(`.id('${id}')`)
    assert.ok(at > 0, `${id} 缺失`)
    const head = page.slice(Math.max(0, at - 1400), at)
    assert.ok(head.includes('.selectedColor(this.tc(Th.c.green))'), `${id}: selectedColor 绿应保留`)
    assert.ok(head.includes('.switchPointColor(Th.c.toggleKnob)'), `${id}: switchPointColor 白应保留`)
    assert.ok(head.includes('.border({ width: 0.5, color: this.tc(Th.c.toggleStroke) })'), `${id}: 0.5 描边应保留`)
    assert.ok(head.includes('.margin({ right: 0 })'), `${id}: margin right 0 应保留`)
    assert.ok(head.includes('.switchStyle({'), `${id}: switchStyle 缺失`)
  }
})

test('FIX-36 关闭态轨道色跟随主题: Th.c.fillSecondary 浅色 6% 黑 / 深色 12% 白 (Windows tokens.css L60/L180)', () => {
  assert.ok(/fillSecondary: string = '#0f000000'/.test(theme), '浅色 fillSecondary 应为 #0f000000')
  assert.ok(/v\.fillSecondary = '#1fffffff'/.test(theme), '深色 fillSecondary 应为 #1fffffff')
})

test('FIX-36 许可三角贴行左缘: 8x16 框 / points 贴左 / 旋转中心 (4,8); 两行 Row space 7 => 文字 x = 306+8+7 = 321', () => {
  const mk = page.match(/@Builder\s+licMarker\(open: boolean\) \{([\s\S]*?)\n  \}/)
  assert.ok(mk, 'licMarker @Builder 缺失')
  assert.ok(/Polygon\(\{ width: 8, height: 16 \}\)/.test(mk![1]), 'FIX-36: 标记框宽 8')
  assert.ok(mk![1].includes('.points([[0, 3.5], [0, 12.5], [8, 8]])'), 'FIX-36: 三角贴左')
  assert.ok(mk![1].includes('.width(8).height(16)'), 'FIX-36: 标记 .width(8).height(16)')
  assert.ok(mk![1].includes('centerX: 4, centerY: 8'), 'FIX-36: 旋转中心 (4,8)')
  assert.ok(mk![1].includes('.rotate({ angle: open ? 90 : 0'), '展开顺时针 90° 不变')
  assert.ok(mk![1].includes(".accessibilityLevel('no')"), '三角不进 a11y 树不变')
  const rows = page.match(/Row\(\{ space: 7 \}\) \{[^\n]*\n\s*this\.licMarker\(this\.licOpen === '(inter|lucide)'\)/g) || []
  assert.equal(rows.length, 2, '两行许可的 Row 都应为 space 7 + licMarker')
  assert.ok(!/Row\(\{ space: 8 \}\) \{[^\n]*\n\s*this\.licMarker\(/.test(page), '许可行不应再是 space 8')
})
