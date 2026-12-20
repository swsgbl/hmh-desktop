/** O3-10 会话流纯逻辑单测(基准 Windows parse.ts / ToolRows.tsx / ApprovalCard.tsx 同构)。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseBlocks, tokenizeInline, groupTools, toolCategory, fmtDuration, segmentItems,
  approvalTargetOf, approvalScopeOf, historyItems, toolStateOf,
} from './stream-items.ts'
import type { StreamToolItem, StreamItem } from './stream-items.ts'

const tool = (id: string, name: string, done = true, isError = false): StreamToolItem =>
  ({ kind: 'tool', id, name, argsPreview: '{}', ...(done ? { outputPreview: 'ok', isError } : {}) })

test('parseBlocks: fence + lang + body, closes on same marker', () => {
  const b = parseBlocks('before\n```ts\nconst a = 1\n```\nafter', true)
  assert.deepEqual(b[0], { kind: 'text', body: 'before' })
  assert.deepEqual(b[1], { kind: 'code', lang: 'ts', body: 'const a = 1' })
  assert.deepEqual(b[2], { kind: 'text', body: 'after' })
})

test('parseBlocks: unclosed fence keeps body to end (streaming half state)', () => {
  const b = parseBlocks('x\n```js\nlet a', true)
  assert.equal(b.length, 2)
  assert.equal(b[1]?.kind, 'code')
  assert.equal((b[1] as { body: string }).body, 'let a')
})

test('parseBlocks: headings h1-h6, lists ul/ol loose, quote strips marker, blank splits text', () => {
  const b = parseBlocks('# 一\n## 二\n### 三\n- a\n- b\n\n- c\n1. x\n2) y\n> q1\n>q2\n\np', true)
  assert.deepEqual(b.map((x) => x.kind), ['heading', 'heading', 'heading', 'list', 'list', 'quote', 'text'])
  assert.deepEqual(b[0], { kind: 'heading', level: 1, text: '一' })
  assert.deepEqual(b[3], { kind: 'list', ordered: false, items: ['a', 'b', 'c'] })
  assert.deepEqual(b[4], { kind: 'list', ordered: true, items: ['x', 'y'] })
  assert.deepEqual(b[5], { kind: 'quote', body: 'q1\nq2' })
  assert.deepEqual(b[6], { kind: 'text', body: 'p' })
})

test('parseBlocks: markdown=false only recognises fences (user turn)', () => {
  const b = parseBlocks('# not heading\n- not list\n```\ncode\n```', false)
  assert.deepEqual(b[0], { kind: 'text', body: '# not heading\n- not list' })
  assert.equal(b[1]?.kind, 'code')
})

test('parseBlocks: empty → []', () => { assert.deepEqual(parseBlocks('', true), []) })

test('tokenizeInline: code / strong / em / link, unsafe link stays text, half markers literal', () => {
  const t = tokenizeInline('a `c` **b** *i* [l](https://x.y) [j](javascript:1) ** 加 ** 2*3*4')
  assert.deepEqual(t.map((x) => x.kind), ['text', 'code', 'text', 'strong', 'text', 'em', 'text', 'link', 'text', 'text', 'text'])
  assert.deepEqual(t[7], { kind: 'link', text: 'l', url: 'https://x.y' })
  const joined = t.map((x) => x.text).join('')
  assert.equal(joined, 'a c b i l [j](javascript:1) ** 加 ** 2*3*4')
})

test('tokenizeInline: 、*斜体*、 recognised (CJK, no spaces)', () => {
  const t = tokenizeInline('、*斜体*、')
  assert.deepEqual(t[1], { kind: 'em', text: '斜体' })
})

test('tokenizeInline: plain → single text', () => { assert.deepEqual(tokenizeInline('plain'), [{ kind: 'text', text: 'plain' }]) })

test('groupTools: ≥2 consecutive done merge; running / error break runs', () => {
  const g = groupTools([tool('1', 'a'), tool('2', 'b'), tool('3', 'c', false), tool('4', 'd'), tool('5', 'e', true, true), tool('6', 'f')])
  assert.deepEqual(g.map((x) => x.kind), ['group', 'tool', 'tool', 'tool', 'tool'])
  assert.equal((g[0] as { id: string }).id, 'g-1')
  assert.equal((g[0] as { tools: unknown[] }).tools.length, 2)
})

test('groupTools: single done tool stays alone', () => {
  assert.deepEqual(groupTools([tool('1', 'a')]).map((x) => x.kind), ['tool'])
})

test('toolCategory: Windows mapping', () => {
  assert.equal(toolCategory('delete_file'), 'trash')
  assert.equal(toolCategory('write_file'), 'pencil')
  assert.equal(toolCategory('run_command'), 'terminal')
  assert.equal(toolCategory('web_search'), 'globe')
  assert.equal(toolCategory('read_file'), 'file')
  assert.equal(toolCategory('mcp_tool'), 'wrench')
})

test('fmtDuration: ms / s / m', () => {
  const s = '2026-01-01T00:00:00.000Z'
  assert.equal(fmtDuration(undefined, undefined), null)
  assert.equal(fmtDuration(s, s), '1ms')
  assert.equal(fmtDuration(s, '2026-01-01T00:00:00.340Z'), '340ms')
  assert.equal(fmtDuration(s, '2026-01-01T00:00:01.230Z'), '1.2s')
  assert.equal(fmtDuration(s, '2026-01-01T00:02:05.000Z'), '2m 05s')
})

test('segmentItems: consecutive tools become one segment in original order', () => {
  const items: StreamItem[] = [
    { kind: 'user', id: 'u', text: 'q' },
    tool('1', 'a'), tool('2', 'b'),
    { kind: 'assistant', id: 'a', text: 'ans' },
    tool('3', 'c'),
  ]
  const seg = segmentItems(items)
  assert.deepEqual(seg.map((x) => x.kind), ['item', 'tools', 'item', 'tools'])
  assert.equal((seg[1] as { tools: unknown[] }).tools.length, 2)
})

test('approvalTargetOf / approvalScopeOf', () => {
  assert.equal(approvalTargetOf('{"command":"ls","a":1}'), 'ls')
  assert.equal(approvalTargetOf('not json\nsecond'), 'not json')
  assert.equal(approvalScopeOf('run_command'), 'exec')
  assert.equal(approvalScopeOf('write_file'), 'write')
  assert.equal(approvalScopeOf('read_file'), 'read')
  assert.equal(approvalScopeOf('delete_x'), 'delete')
  assert.equal(approvalScopeOf('fetch_url'), 'net')
  assert.equal(approvalScopeOf('zzz'), 'tool')
})

test('historyItems: user/assistant only, last 40', () => {
  const msgs = Array.from({ length: 50 }, (_, i) => ({ role: i % 2 === 0 ? 'user' : 'assistant', text: `m${i}` }))
  const h = historyItems(msgs)
  assert.equal(h.length, 40)
  assert.equal(h[0]?.id, 'h-u-10')
  assert.equal(h[0]?.text, 'm10')
  assert.deepEqual(historyItems([{ role: 'system', text: 'x' }]), [])
})

test('toolStateOf', () => {
  assert.equal(toolStateOf(tool('1', 'a', false)), 'running')
  assert.equal(toolStateOf(tool('1', 'a', true, true)), 'error')
  assert.equal(toolStateOf(tool('1', 'a')), 'done')
})
