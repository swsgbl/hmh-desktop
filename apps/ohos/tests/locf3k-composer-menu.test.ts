import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// LOC-F3k(2026-12-13):输入区「+」菜单的悬停行与其它菜单一致 —— accent 底白字。
// 背景:Windows 的「+」菜单与「更多」菜单共用 ui/Menu.tsx(.menu-item.is-active = accent 底 + label-on-accent);
// 深开鸿这边「+」菜单是单独一份组件(ComposerMenu.ets),悬停行一直是灰底(fillTertiary)深字 —— LOC-F3h 配对时查出来的。
// 这里的断言读真实源码。
const rd = (rel: string): string => readFileSync(new URL(`../entry/src/main/ets/components/${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const CM = rd('ComposerMenu.ets')
const ME = rd('Menu.ets')
const count = (text: string, what: string): number => text.split(what).length - 1
/** menuRow 那一段(@Builder 的头一行到它的收尾) */
const rowBlock = (): string => {
  const a = CM.indexOf('  menuRow(r: ComposerMenuRow) {')
  const b = CM.indexOf('\n  }\n', a)
  assert.ok(a >= 0 && b > a, 'menuRow 还在')
  return CM.slice(a, b)
}

test('LOC-F3k:「+」菜单的悬停行是 accent 底(走 Th.solid),不再是灰色填充', () => {
  const row = rowBlock()
  assert.equal(count(row, '.linearGradient(Th.solid(this.menuHover === r.id ? this.tc(Th.c.accent) : Color.Transparent))'), 1)
  assert.equal(count(row, '.backgroundColor('), 0, '行上不再有 .backgroundColor(灰底那一种)')
  assert.equal(count(CM, 'fillTertiary'), 0, '组件里不再拿 fillTertiary 当悬停底')
})

test('LOC-F3k:悬停行的文字与图标是 on-accent 白;没悬停时是 label / label2', () => {
  const row = rowBlock()
  assert.equal(count(row, '.fontColor(this.tc(this.menuHover === r.id ? Th.c.onAccent : Th.c.label))'), 1)
  assert.equal(count(row, 'LucideIcon({ name: r.icon, side: 16, color: this.tc(this.menuHover === r.id ? Th.c.onAccent : Th.c.label2) })'), 1)
  assert.equal(count(row, 'Th.c.onAccent'), 2, '行上的 onAccent 恰好两处(文字 + 图标)')
})

test('LOC-F3k:悬停的接线还在(指针进来记下是哪一行, 离开清掉)', () => {
  const row = rowBlock()
  assert.equal(count(row, '.onHover((h: boolean) => {'), 1)
  assert.equal(count(row, "this.menuHover = h ? r.id : ''"), 1)
})

test('LOC-F3k:tc() 只收 string —— 三元式里带 Color.Transparent 的不包在 tc() 里面(第一版草稿就是这么写, 单测全绿、到设备编译才报)', () => {
  const calls = CM.match(/this\.tc\([^)]*\)/g) || []
  assert.ok(calls.length >= 3, '组件里应有 tc() 的调用')
  for (const c of calls) assert.equal(c.includes('Color.'), false, `${c} 的参数里混了 Color`)
})

test('LOC-F3k:与「更多」菜单的高亮行用的是同一组令牌(accent + onAccent)', () => {
  assert.equal(count(ME, '.linearGradient(Th.solid(this.isActive(m) ? this.tc(Th.c.accent) : Color.Transparent))'), 1)
  assert.equal(count(ME, 'return this.tc(Th.c.onAccent)'), 1, '主文字色 ink: 选中 → 白')
  assert.equal(count(ME, 'return this.isActive(m) ? this.tc(Th.c.onAccent) : this.tc(Th.c.label2)'), 1, '次要色 ink2: 选中 → 白')
})

test('LOC-F3k:容器与行的尺寸一个没动(宽 200、间距 7、行高、圆角、内边距)', () => {
  const row = rowBlock()
  assert.equal(count(CM, '.width(200)\n'), 1)
  for (const s of ['Row({ space: 7 })', ".width('100%')", '.height(Metrics.menuItemH)', '.padding({ left: 8, right: 8 })', '.borderRadius(Metrics.menuItemRadius)']) {
    assert.equal(count(row, s), 1, `行里应有「${s}」`)
  }
  assert.equal(count(CM, '.padding(5)\n'), 1)
})
