import { test } from 'node:test'
import assert from 'node:assert/strict'
import { toRunEvent, reduce, newChatState, decideApproval } from './reducer-core.ts'
import { approvalTargetOf } from './stream-items.ts'
import { buildDebugApprovalFrame, DBG_APPROVAL_ID, wantDebugApproval } from './approval-debug.ts'

/**
 * O3-10 E5 调试钩子(hmhApproval=1): 假信封必须走与内核 approval.required 完全相同的 Reducer 路径,
 * 产出一张「需要批准」卡(approvalId / tool / argsPreview / risk 齐全, decided=null);
 * 会话不匹配的帧仍被 sessionId 过滤丢弃(不能把别的会话的卡注入进来)。
 */

const SESSION = 'sess-dbg-ap'

test('E5 hook: 信封 event=hmh kind=approval.required → toRunEvent 认出 approval.required, approvalId/tool/argsPreview/risk 进 payload', () => {
  const f = buildDebugApprovalFrame({ sessionId: SESSION, now: () => '2026-12-05T08:00:00.000Z' })!
  assert.equal(f.event, 'hmh')
  assert.equal(f.id, '')
  const d = JSON.parse(f.data)
  assert.equal(d.kind, 'approval.required')
  assert.equal(d.sessionId, SESSION)
  assert.equal(d.payload.approvalId, DBG_APPROVAL_ID)
  assert.equal(d.payload.tool, 'write_file')
  assert.ok(String(d.payload.argsPreview).includes('o310-approval-proof.txt'))
  assert.ok(String(d.payload.risk).length > 0)
  const ev = toRunEvent({ id: f.id, event: f.event, data: d }, SESSION, 1)
  assert.ok(ev !== null)
  assert.equal(ev!.kind, 'approval.required')
  assert.equal(ev!.sessionId, SESSION)
})

test('E5 hook: reduce 后 items 末尾是一张未决定的审批卡, chat.approval 同步置位', () => {
  const f = buildDebugApprovalFrame({ sessionId: SESSION })!
  const ev = toRunEvent({ id: f.id, event: f.event, data: JSON.parse(f.data) }, SESSION, 1)
  assert.ok(ev !== null)
  let st = newChatState(SESSION)
  st = reduce(st, ev!)
  const last = st.items[st.items.length - 1] as unknown as { kind: string; approvalId: string; tool: string; argsPreview: string; risk: string; decided: boolean | null }
  assert.ok(last, 'items 应有审批卡')
  assert.equal(last.kind, 'approval')
  assert.equal(last.approvalId, DBG_APPROVAL_ID)
  assert.equal(last.tool, 'write_file')
  assert.equal(last.decided, null)
  assert.ok(last.argsPreview.includes('o310-approval-proof.txt'))
  assert.ok(last.risk.length > 0)
  // 卡片「目标」行 = 从 argsPreview 解析 path(与正式卡同一解析器)
  assert.equal(approvalTargetOf(last.argsPreview), 'o310-approval-proof.txt')
  // 已决定 → 结果行(AppStore.decideApproval / Reducer decideApproval 同语义)
  const decided = decideApproval(st.items, DBG_APPROVAL_ID, false) as unknown as Array<{ approvalId: string; decided: boolean | null }>
  const d = decided[decided.length - 1]
  assert.equal(d.approvalId, DBG_APPROVAL_ID)
  assert.equal(d.decided, false)
  assert.ok(st.approval !== null && st.approval !== undefined, 'chat.approval 应被置位')
})

test('E5 hook: 会话不匹配 → Reducer 丢弃(不能把别的会话的审批卡注入当前会话)', () => {
  const f = buildDebugApprovalFrame({ sessionId: 'sess-other' })!
  const ev = toRunEvent({ id: f.id, event: f.event, data: JSON.parse(f.data) }, SESSION, 1)
  assert.equal(ev, null)
})

test('E5 hook: 空 sessionId → 不构造帧(与 AppStore 守卫一致, startSse(\'\') 的全局流不注入)', () => {
  assert.equal(buildDebugApprovalFrame({ sessionId: '' }), null)
})

test('E5 hook: want 参数守卫只有字面 "1" 开启; 其它(空 / "0" / "true" / undefined)一律关闭 → 正式路径永不注入', () => {
  assert.equal(wantDebugApproval('1'), true)
  assert.equal(wantDebugApproval(''), false)
  assert.equal(wantDebugApproval('0'), false)
  assert.equal(wantDebugApproval('true'), false)
  assert.equal(wantDebugApproval(undefined), false)
})
