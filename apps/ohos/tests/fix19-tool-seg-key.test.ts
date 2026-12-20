/**
 * FIX-19 #2: outer ForEach key of a tool segment (StreamItemsView) must change on completion and on
 * expand/collapse, otherwise ArkUI reuses the segment node and the tool card keeps "running" forever
 * (seen in v7-fix14-demo-send-light.jpeg: read_file still "executing" after the chain had finished).
 * Twin of StreamItems.ets toolSegKey. Run: node --import tsx --test apps/ohos/tests/fix19-tool-seg-key.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { groupTools, toolSegKey } from './stream-items.ts'
import type { StreamToolItem } from './stream-items.ts'

const tool = (id: string, name: string, done: boolean, isError = false): StreamToolItem =>
  ({ kind: 'tool', id, name, argsPreview: '{}', ...(done ? { outputPreview: 'ok', isError } : {}) })

test('FIX-19 #2 key changes when a single tool completes (running -> done)', () => {
  const running = groupTools([tool('t1', 'read_file', false)])
  const done = groupTools([tool('t1', 'read_file', true)])
  const a = toolSegKey(0, running, [])
  const b = toolSegKey(0, done, [])
  assert.notEqual(a, b, 'completion must produce a new outer key so the segment is rebuilt in place')
  assert.match(a, /:t:t1:r:/)
  assert.match(b, /:t:t1:d:/)
})

test('FIX-19 #2 key changes when a tool completes with an error (running -> error)', () => {
  const running = groupTools([tool('t1', 'write_file', false)])
  const failed = groupTools([tool('t1', 'write_file', true, true)])
  assert.notEqual(toolSegKey(0, running, []), toolSegKey(0, failed, []))
  assert.match(toolSegKey(0, failed, []), /:t:t1:e:/)
})

test('FIX-19 #2 key is stable while nothing changed (same state -> same key, no needless rebuild)', () => {
  const blocks = groupTools([tool('t1', 'read_file', false)])
  assert.equal(toolSegKey(3, blocks, []), toolSegKey(3, blocks, []))
})

test('FIX-19 #2 key changes on expand / collapse (openIds reported via onOpen)', () => {
  const blocks = groupTools([tool('t1', 'read_file', true)])
  const closed = toolSegKey(0, blocks, [])
  const opened = toolSegKey(0, blocks, ['t1'])
  const reclosed = toolSegKey(0, blocks, [])
  assert.notEqual(closed, opened)
  assert.equal(closed, reclosed)
  assert.match(opened, /:t:t1:d:o$/)
})

test('FIX-19 #2 group segment: key carries every member id + state + the group expand flag', () => {
  const gRunning = groupTools([tool('t1', 'read_file', true), tool('t2', 'read_file', true), tool('t3', 'write_file', false)])
  // two completed consecutive -> one group + one standalone running card
  assert.equal(gRunning.length, 2)
  const gDone = groupTools([tool('t1', 'read_file', true), tool('t2', 'read_file', true), tool('t3', 'write_file', true, true)])
  const a = toolSegKey(1, gRunning, [])
  const b = toolSegKey(1, gDone, [])
  assert.notEqual(a, b)
  assert.match(a, /:g:g-t1:c\/t1d\/t2d:t:t3:r:c$/)
  assert.match(b, /:g:g-t1:c\/t1d\/t2d:t:t3:e:c$/)
  const gOpen = toolSegKey(1, gRunning, ['g-t1'])
  assert.notEqual(a, gOpen)
  assert.match(gOpen, /:g:g-t1:o\//)
})

test('FIX-19 #2 segment index is part of the key (segments never swap identity)', () => {
  const blocks = groupTools([tool('t1', 'read_file', true)])
  assert.notEqual(toolSegKey(0, blocks, []), toolSegKey(1, blocks, []))
})
