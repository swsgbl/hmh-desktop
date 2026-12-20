// FIX-9 ② 回归: Esc 层栈里子菜单是独立一层(Windows ui/Menu.tsx 每个子菜单各自 useEscapeLayer):
//  子菜单开着时按一次 Esc 只收子菜单(⋯ 菜单还开着), 再按一次才关 ⋯ 菜单; 关父菜单时子菜单随之清空(不留残值)。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const index = readFileSync(join(here, '..', 'entry', 'src', 'main', 'ets', 'pages', 'Index.ets'), 'utf8').replace(/\r\n/g, '\n')

test('Index.syncLayers: moreSub is stacked AFTER moreMenu and only while both are open', () => {
  const fn = index.match(/private syncLayers\(\): void \{[\s\S]*?\n  \}/)
  assert.ok(fn, 'syncLayers exists')
  const body = fn![0]
  const iMenu = body.indexOf("want.push('moreMenu')")
  const iSub = body.indexOf("want.push('moreSub')")
  assert.ok(iMenu > 0 && iSub > iMenu, 'moreSub pushed after moreMenu → popped first by closeTopLayer')
  assert.ok(/if \(this\.moreMenuOpen && this\.moreSubId !== ''\) \{ want\.push\('moreSub'\) \}/.test(body), 'moreSub gated on parent open AND submenu id set')
})

test('Index.closeLayer: moreSub only clears the submenu; moreMenu also clears the submenu (no leftover id)', () => {
  const fn = index.match(/private closeLayer\(id: string\): void \{[\s\S]*?\n  \}/)
  assert.ok(fn, 'closeLayer exists')
  const body = fn![0]
  assert.ok(/else if \(id === 'moreSub'\) \{ this\.moreSubId = '' \}/.test(body), 'moreSub layer closes only the submenu')
  assert.ok(/else if \(id === 'moreMenu'\) \{ this\.moreMenuOpen = false; this\.moreSubId = '' \}/.test(body), 'closing the parent ⋯ menu also clears moreSubId')
})

test('Esc path goes through closeTopLayer (sync → pop top)', () => {
  const key = index.match(/private onRootKey\(e: KeyEvent\): boolean \{[\s\S]*?\n  \}/)
  assert.ok(key && /this\.closeTopLayer\(\)/.test(key![0]), 'onRootKey uses closeTopLayer')
  const top = index.match(/private closeTopLayer\(\): boolean \{[\s\S]*?\n  \}/)
  assert.ok(top && /this\.syncLayers\(\)[\s\S]*?this\.layers\.pop\(\)[\s\S]*?this\.closeLayer\(id\)/.test(top![0]), 'syncLayers → pop → closeLayer')
})
