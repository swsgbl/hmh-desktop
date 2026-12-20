// FIX-34 回归(向导三处样式差, FIX-31 审查查出):
//   ①标题常规字重: large-title 400 26px/32px(首页/完成页), title-1 400 22px/26px(其余页) —— tokens.css L20/L22
//   ②禁用的「上一步」只降透明度 .4, 图标/文字颜色不变 —— app.css L78 .btn:disabled{opacity:.4}
//   ③卡片外框: width 620 · max-width/max-height 100%(overlay padding 10/12 → 窗口高−20 / 宽−24) · 整卡滚动 —— wizard.css L2-12;
//     install/config 正文不再 Scroll().layoutWeight(1) 撑满; 遮罩无 onClick(SetupWizard.tsx L216)
// 结构用源码锁定; 真机坐标见 RESUME FIX-34 结果。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const src = readFileSync(join(here, '..', 'entry', 'src', 'main', 'ets', 'pages', 'Wizard.ets'), 'utf8').replace(/\r\n/g, '\n')

test('FIX-34 ①: pageTitle = 22px/26px 常规, lead = 26px/32px 常规(tokens.css title-1 / large-title 都是 400)', () => {
  const m = src.match(/pageTitle\(label: string, lead: boolean\) \{[\s\S]*?\n  \}/)
  assert.ok(m, 'pageTitle builder')
  assert.match(m![0], /\.fontSize\(lead \? 26 : 22\)/, 'title-1 22px(旧 20)')
  assert.match(m![0], /\.lineHeight\(lead \? 32 : 26\)/, '行高 32 / 26')
  assert.match(m![0], /\.fontWeight\(FontWeight\.Normal\)/, '常规字重(旧 Bold / 600)')
  assert.doesNotMatch(m![0], /FontWeight\.(Bold|Medium|Bolder)|fontWeight\(600\)/, '标题不再加粗')
})

test('FIX-34 ②: 「上一步」禁用态只降透明度, 图标与文字颜色恒为 label', () => {
  const blk = src.slice(src.indexOf('// 上一步(.btn.ghost.wizard-back'), src.indexOf('.onClick(() => this.back())'))
  assert.match(blk, /LucideIcon\(\{ name: 'chevron-left', side: 12, color: this\.tc\(Th\.c\.label\) \}\)/, '图标颜色不随禁用变化')
  assert.match(blk, /\.fontColor\(this\.tc\(Th\.c\.label\)\)/, '文字颜色不随禁用变化')
  assert.doesNotMatch(blk, /label3/, '禁用态不再换成 label3(旧: 换色又乘 .4, 两次变淡)')
  assert.match(blk, /\.opacity\(backDisabled\(this\.page\) \? 0\.4 : 1\)/, '禁用 = opacity .4(同 Windows .btn:disabled)')
})

test('FIX-34 ③a: 卡片 620 宽, 上限 = overlay 内容区 100%(窗口宽−24 / 高−20), 不再是 92%', () => {
  const m = src.match(/\n\s*\.width\(620\)\n\s*\.constraintSize\(\{ maxWidth: '100%', maxHeight: '100%' \}\)/)
  assert.ok(m, 'card width 620 + max 100%')
  assert.doesNotMatch(src, /maxHeight: '92%'/, '不再用 92% 上限')
  const ov = src.match(/\.id\('p-wizard'\)[^\n]*\n\s*\}\s*\n\s*\.width\('100%'\)\s*\n\s*\.height\('100%'\)\s*\n\s*\.padding\(\{ left: 12, right: 12, top: 10, bottom: 10 \}\)/)
  assert.ok(ov, 'overlay 内容区 Stack padding 10/12(wizard.css L3)')
})

test('FIX-34 ③b: 卡片是整卡滚动的 Scroll(标题/正文/底栏一起滚), install/config 正文不再 layoutWeight(1) 撑满', () => {
  const open = src.indexOf('Scroll() {\n')
  assert.ok(open > 0 && /Column\(\{ space: 14 \}\) \{/.test(src.slice(open, open + 200)), 'card = Scroll > Column(space 14)')
  const card = src.slice(open, src.indexOf(".id('p-wizard')", open))
  assert.match(card, /\.width\(620\)[\s\S]*\.scrollable\(ScrollDirection\.Vertical\)/, '整卡可滚动')
  assert.doesNotMatch(src, /\}\s*\n\s*\.width\('100%'\)\s*\n\s*\.layoutWeight\(1\)\s*\n\s*\}/, '向导内没有 Scroll/容器用 layoutWeight(1) 撑满的滚动正文(旧 install/config)')
  for (const b of ['installBody', 'configBody']) {
    const body = src.match(new RegExp(`  ${b}\\(\\) \\{[\\s\\S]*?\\n  \\}`))
    assert.ok(body, b)
    assert.doesNotMatch(body![0].replace(/\/\/[^\n]*/g, ''), /Scroll\(\)/, `${b} 正文不再包 Scroll`)
  }
})

test('FIX-34 ③c: 遮罩无 onClick(Windows .wizard-overlay 不点遮罩关闭)', () => {
  const scrim = src.match(/Column\(\)\s*\n\s*\.width\('100%'\)\s*\n\s*\.height\('100%'\)\s*\n\s*\.backgroundColor\(this\.tc\(Th\.c\.bgScrimStrong\)\)([\s\S]*?)\n\s*\/\/ FIX-34/)
  assert.ok(scrim, 'scrim block')
  assert.doesNotMatch(scrim![0], /\.onClick/, '遮罩不再 onClick 关闭')
})
