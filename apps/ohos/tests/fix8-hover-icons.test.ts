// FIX-8 C6 回归: 会话行 4 个悬停钮的图标颜色必须按 btnHeld 条件渲染(子组件重建),
// 不能把三元塞进 LucideIcon.color —— LucideIcon.color 是普通成员(非 @Prop), 父重渲染不推新值,
// 设备实证: 悬停删除钮不变红(KaihongOS 6.1.1.17, diff 只有底色变化)。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const src = readFileSync(join(here, '..', 'entry', 'src', 'main', 'ets', 'components', 'SessionRowItem.ets'), 'utf8')

test('SessionRowItem: no LucideIcon call folds btnHeld into color (would not re-render on hover)', () => {
  const offenders: string[] = []
  for (const line of src.split(/\r?\n/)) {
    if (/LucideIcon\(/.test(line) && /btnHeld/.test(line) && /color:/.test(line)) offenders.push(line.trim())
  }
  assert.deepEqual(offenders, [], 'fold btnHeld into a conditional render instead')
})

test('SessionRowItem: 4 hover buttons (star/download/archive/trash) render hovered + default icon branches', () => {
  for (const [key, icon] of [[':pin', 'star'], [':export', 'download'], [':archive', 'archive'], [':delete', 'trash']] as const) {
    const branchRe = new RegExp(`if \\(this\\.btnHeld === this\\.rowId\\(\\) \\+ '${key}'\\) \\{\\s*\\n\\s*LucideIcon\\(\\{ name: '${icon}'`, 'm')
    assert.ok(branchRe.test(src), `missing hovered branch for ${icon}`)
    // FIX-29: 尾钮移到外层 .session-row, 缩进随之变化 —— 断言改为缩进无关
    const elseRe = new RegExp(`\\} else \\{\\s*\\n\\s*LucideIcon\\(\\{ name: '${icon}'`)
    assert.ok(elseRe.test(src), `missing default branch for ${icon}`)
  }
})

test('SessionRowItem: trash hovered icon uses redText (Windows app.css L260 .session-export.danger:hover)', () => {
  const m = src.match(/':delete'\) \{\s*\n\s*LucideIcon\(\{ name: 'trash', side: 12, color: \(this\.active\) && this\.winActive \? this\.tc\(Th\.c\.onAccent\) : this\.tc\(Th\.c\.redText\) \}\)/)
  assert.ok(m, 'trash hovered branch must resolve to Th.c.redText')
})
