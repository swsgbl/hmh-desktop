/** v7 O3-10: 会话流 items 单一交错列表维护(基准 Windows App.tsx L196-279 reducer 段)。
 *  覆盖: user 回流去重 / tool started+completed 回填 / 连续完成合并分段 / approval 决定结果行 /
 *  artifact.created / run.failed code+runId / payload 嵌套取值。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toRunEvent, reduce, newChatState } from './reducer-core.ts'
import { segmentItems, groupTools, historyItems } from './stream-items.ts'
import type { StreamItem, StreamToolItem } from './stream-items.ts'

const S1 = 'sess-o310'
const env = (data: any, id = ''): any => ({ id, event: 'hmh', data: { schemaVersion: 1, sessionId: S1, ...data } })
const items = (st: { items: StreamItem[] }): StreamItem[] => st.items
const kinds = (st: { items: StreamItem[] }): string[] => items(st).map((x) => x.kind)

test('items: run.started 推 user; task 以本地发送原文结尾 → 不重复(Windows L196-206)', () => {
  const st0 = newChatState()
  const local = { ...st0, lastSentText: '列出当前目录', items: [{ kind: 'user', id: 'local-1', text: '列出当前目录' }] }
  const dup = reduce(local, toRunEvent(env({ eventId: 'e1', kind: 'run.started', runId: 'r1', payload: { task: '列出当前目录', mode: 'ask' } }), S1, 1)!)
  assert.equal(dup.items.length, 1)
  assert.equal(dup.runId, 'r1')
  const fresh = reduce(st0, toRunEvent(env({ eventId: 'e1', kind: 'run.started', payload: { task: '你好' } }), S1, 1)!)
  assert.deepEqual(kinds(fresh), ['user'])
  assert.equal((fresh.items[0] as any).text, '你好')
})

test('items: tool.started payload.argsPreview 入列; tool.completed 回填 outputPreview+completedAt(从尾向前找同名未完成)', () => {
  let st = newChatState()
  st = reduce(st, toRunEvent(env({ eventId: 't1', kind: 'tool.started', occurredAt: '2026-12-05T01:00:00.000Z', payload: { name: 'run_command', argsPreview: '{"command":"dir"}' } }), S1, 1)!)
  const t = st.items[0] as StreamToolItem
  assert.equal(t.kind, 'tool')
  assert.equal(t.name, 'run_command')
  assert.equal(t.argsPreview, '{"command":"dir"}')
  assert.equal(t.startedAt, '2026-12-05T01:00:00.000Z')
  assert.equal(t.outputPreview, undefined)
  st = reduce(st, toRunEvent(env({ eventId: 't2', kind: 'tool.completed', occurredAt: '2026-12-05T01:00:02.500Z', payload: { name: 'run_command', isError: false, outputPreview: 'a.txt\nb.txt' } }), S1, 2)!)
  const t2 = st.items[0] as StreamToolItem
  assert.equal(t2.outputPreview, 'a.txt\nb.txt')
  assert.equal(t2.isError, false)
  assert.equal(t2.completedAt, '2026-12-05T01:00:02.500Z')
  assert.equal(st.items.length, 1)   // 回填, 不追加
})

test('items: run.completed 推 assistant + turnsum 两条; tokens = prompt+completion', () => {
  let st = newChatState()
  st = reduce(st, toRunEvent(env({ eventId: 'r1', kind: 'run.started', payload: { task: 'hi' } }), S1, 1)!)
  st = reduce(st, toRunEvent(env({ eventId: 'c1', kind: 'run.completed', payload: { text: '答案', turns: 2, toolUses: 3, usage: { promptTokens: 100, completionTokens: 50 } } }), S1, 2)!)
  assert.deepEqual(kinds(st), ['user', 'assistant', 'turnsum'])
  const sum = st.items[2] as any
  assert.deepEqual([sum.turns, sum.tools, sum.tokens], [2, 3, 150])
  assert.equal((st.items[1] as any).text, '答案')
})

test('items: 连续 ≥2 已完成工具 → segmentItems+groupTools 合并为「N 个步骤」; 运行中/出错单独成行', () => {
  let st = newChatState()
  const tool = (id: string, name: string): void => {
    st = reduce(st, toRunEvent(env({ eventId: id, kind: 'tool.started', payload: { name, argsPreview: '{}' } }), S1, 1)!)
    st = reduce(st, toRunEvent(env({ eventId: id + '-c', kind: 'tool.completed', payload: { name, isError: false, outputPreview: 'ok' } }), S1, 2)!)
  }
  tool('a', 'read_file')
  tool('b', 'list_dir')
  st = reduce(st, toRunEvent(env({ eventId: 'c', kind: 'tool.started', payload: { name: 'run_command', argsPreview: '{}' } }), S1, 3)!)
  const segs = segmentItems(st.items)
  assert.equal(segs.length, 1)
  const blocks = groupTools((segs[0] as any).tools)
  assert.equal(blocks.length, 2)
  assert.equal(blocks[0].kind, 'group')
  assert.equal((blocks[0] as any).tools.length, 2)
  assert.equal(blocks[1].kind, 'tool')   // 运行中的单独
  st = reduce(st, toRunEvent(env({ eventId: 'c-c', kind: 'tool.completed', payload: { name: 'run_command', isError: true, outputPreview: 'boom' } }), S1, 4)!)
  const b2 = groupTools((segmentItems(st.items)[0] as any).tools)
  assert.equal(b2.length, 2)
  assert.equal((b2[1] as any).tool.isError, true)
})

test('items: approval.required 推卡(payload argsPreview/risk/approvalId); approval.done 置 decided 不删卡', () => {
  let st = newChatState()
  st = reduce(st, toRunEvent(env({ eventId: 'ap1', kind: 'approval.required', payload: { approvalId: 'apv-9', tool: 'harmony_install', argsPreview: '{"hap":"a.hap"}', risk: '将安装到设备' } }), S1, 1)!)
  assert.deepEqual(kinds(st), ['approval'])
  const c = st.items[0] as any
  assert.deepEqual([c.approvalId, c.tool, c.argsPreview, c.risk, c.decided], ['apv-9', 'harmony_install', '{"hap":"a.hap"}', '将安装到设备', null])
  st = reduce(st, toRunEvent(env({ eventId: 'ap2', kind: 'approval.done', payload: { approvalId: 'apv-9', granted: true } }), S1, 2)!)
  assert.equal(st.approval, null)                 // 顶部 pending 卡清
  assert.equal((st.items[0] as any).decided, true) // 列表卡留, 结果行「已批准」
  // 旧 LAN granted 顶层
  let st2 = newChatState()
  st2 = reduce(st2, toRunEvent({ id: '', event: 'approvalReq', data: { name: 'x', args: {}, sessionId: S1 } }, S1, 1)!)
  st2 = reduce(st2, toRunEvent({ id: '', event: 'approvalDone', data: { name: 'x', granted: false, sessionId: S1 } }, S1, 2)!)
  assert.equal((st2.items[0] as any).decided, false)
})

test('items: artifact.created 推交付物行(relPath/title, title 缺省 relPath); 缺 artifact 不推', () => {
  let st = newChatState()
  st = reduce(st, toRunEvent(env({ eventId: 'ar1', kind: 'artifact.created', payload: { artifact: { relPath: 'docs/a.md', title: 'A' } } }), S1, 1)!)
  st = reduce(st, toRunEvent(env({ eventId: 'ar2', kind: 'artifact.created', payload: { artifact: { relPath: 'out/b.txt' } } }), S1, 2)!)
  st = reduce(st, toRunEvent(env({ eventId: 'ar3', kind: 'artifact.created', payload: {} }), S1, 3)!)
  assert.deepEqual(kinds(st), ['artifact', 'artifact'])
  assert.deepEqual([(st.items[0] as any).relPath, (st.items[0] as any).title], ['docs/a.md', 'A'])
  assert.equal((st.items[1] as any).title, 'out/b.txt')
})

test('items: run.failed 推 error{code,message,sessionId,runId}; payload.error 优先, 缺省 UNKNOWN', () => {
  let st = newChatState()
  st = reduce(st, toRunEvent(env({ eventId: 'e1', kind: 'run.started', runId: 'run-7', payload: { task: 'x' } }), S1, 1)!)
  st = reduce(st, toRunEvent(env({ eventId: 'f1', kind: 'run.failed', runId: 'run-7', payload: { error: { code: 'E_TOOL', message: '工具失败' } } }), S1, 2)!)
  const e = st.items[st.items.length - 1] as any
  assert.deepEqual([e.kind, e.code, e.message, e.sessionId, e.runId], ['error', 'E_TOOL', '工具失败', S1, 'run-7'])
  assert.equal(st.lastError, '工具失败')
  const st2 = reduce(newChatState(), toRunEvent(env({ eventId: 'f2', kind: 'run.failed', payload: { error: {} } }), S1, 1)!)
  assert.equal((st2.items[0] as any).code, 'UNKNOWN')
})

test('items: 完整一轮交错顺序 user → tool → assistant → turnsum(Windows 单一列表)', () => {
  let st = newChatState()
  st = reduce(st, toRunEvent(env({ eventId: '1', kind: 'run.started', payload: { task: '问' } }), S1, 1)!)
  st = reduce(st, toRunEvent(env({ eventId: '2', kind: 'tool.started', payload: { name: 'read_file', argsPreview: '{}' } }), S1, 2)!)
  st = reduce(st, toRunEvent(env({ eventId: '3', kind: 'tool.completed', payload: { name: 'read_file', outputPreview: 'ok' } }), S1, 3)!)
  st = reduce(st, toRunEvent(env({ eventId: '4', kind: 'run.completed', payload: { text: '答', turns: 1, toolUses: 1 } }), S1, 4)!)
  assert.deepEqual(kinds(st), ['user', 'tool', 'assistant', 'turnsum'])
  assert.deepEqual(historyItems([{ role: 'user', text: 'a' }, { role: 'system', text: 's' }, { role: 'assistant', text: 'b' }]).map((x) => x.kind), ['user', 'assistant'])
})
