/**
 * FIX-17 ②: 没打开会话(「新建会话」, currentSession='')时, 流区不该显示别的会话的内容。
 * 基准 Windows App.tsx L178 `inView = env.sessionId === activeRef.current`:
 *   items(user / tool / assistant / turnsum / error / artifact / approval 卡)与 text delta 受 inView 门控;
 *   runStatus(running / completed / failed)、line→logs、approval 对象(胶囊 / 通知)不受门控。
 * 「从新建会话发送后自动切到新会话」(send 时带新 sid 再 startSse)不受影响: 新 sid 事件照常归并。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { toRunEvent, reduce, newChatState } from './reducer-core.ts'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const S1 = 'sess-aaaaaaaaaa'
const S2 = 'sess-bbbbbbbbbb'

function env(d: Record<string, unknown>, sid: string, seq: number) {
  return { id: String(seq), event: 'hmh', data: { schemaVersion: 1, kind: d.kind, eventId: d.eventId, runId: 'r1', sessionId: sid, payload: d.payload } } as never
}

test('FIX-17 ②: toRunEvent 给 RunEvent 打 inView(他会话 → false; 当前会话 / 无 sid → true)', () => {
  assert.equal(toRunEvent(env({ kind: 'delta', eventId: 'a', payload: { text: 'x' } }, S2, 1), '', 1)!.inView, false)
  assert.equal(toRunEvent(env({ kind: 'delta', eventId: 'b', payload: { text: 'x' } }, S1, 1), S1, 1)!.inView, true)
  // 无 sid 的旧协议事件照旧放行
  assert.equal(toRunEvent({ id: '', event: 'delta', data: { chunk: 'y' } }, '', 1)!.inView, true)
  assert.equal(toRunEvent({ id: '', event: 'delta', data: { chunk: 'y' } }, S1, 1)!.inView, true)
  // 已打开会话≠事件会话 → 仍整帧丢弃(旧规则保留)
  assert.equal(toRunEvent(env({ kind: 'delta', eventId: 'c', payload: { text: 'x' } }, S2, 1), S1, 1), null)
})

test('FIX-17 ②: 新建会话(currentSession=\'\')时他会话的工具 / 消息 / delta 不进 items / streamBuf', () => {
  let st = newChatState()
  const mk = (d: Record<string, unknown>, seq: number) => toRunEvent(env(d, S2, seq), '', seq)!
  st = reduce(st, mk({ kind: 'run.started', eventId: 'r', payload: { task: '别人的任务' } }, 1))
  st = reduce(st, mk({ kind: 'tool.started', eventId: 't1', payload: { name: 'run_command', argsPreview: '{"command":"dir"}' } }, 2))
  st = reduce(st, mk({ kind: 'delta', eventId: 'd1', payload: { text: '别的会话的字' } }, 3))
  st = reduce(st, mk({ kind: 'tool.completed', eventId: 't1c', payload: { name: 'run_command', outputPreview: 'ok' } }, 4))
  st = reduce(st, mk({ kind: 'artifact.created', eventId: 'ar', payload: { artifact: { relPath: 'docs/a.md' } } }, 5))
  st = reduce(st, mk({ kind: 'run.completed', eventId: 'c', payload: { text: '别人的回答', turns: 1, toolUses: 1 } }, 6))
  assert.equal(st.items.length, 0, 'items 应为空')
  assert.equal(st.streamBuf, '', 'streamBuf 不该拼入他会话的 delta')
  assert.equal(st.messages.length, 0, 'messages 不该混入他会话的回答')
  // 运行态等全局量不受影响(Windows setRunStatus 不门控)
  assert.equal(st.running, false, 'run.completed 照旧置 running=false')
  assert.equal(st.lastFinalText, '别人的回答', 'lastFinalText 是全局量')
})

test('FIX-17 ②: 他会话的 run.started 不清当前会话正在拼的 streamBuf', () => {
  let st = newChatState()
  // 已打开 S1 并在拼接
  st = reduce(st, toRunEvent(env({ kind: 'delta', eventId: 'd1', payload: { text: '正在拼' } }, S1, 1), S1, 1)!)
  assert.equal(st.streamBuf, '正在拼')
  // 之后切到「新建会话」(currentSession=''), S2 的 run.started 回流
  st = reduce(st, toRunEvent(env({ kind: 'run.started', eventId: 'r', payload: { task: '别人' } }, S2, 2), '', 2)!)
  assert.equal(st.streamBuf, '正在拼', '他会话 run.started 不该清 streamBuf')
  assert.equal(st.running, true)
  assert.equal(st.items.length, 0, '他会话的 user 消息不进 items')
})

test('FIX-17 ②: 他会话的 run.completed 不清 streamBuf、不追加 assistant; run.failed 不进 error 行但 lastError / logs 照旧', () => {
  let st = newChatState()
  st = reduce(st, toRunEvent(env({ kind: 'delta', eventId: 'd1', payload: { text: 'abc' } }, S1, 1), S1, 1)!)
  st = reduce(st, toRunEvent(env({ kind: 'run.completed', eventId: 'c', payload: { text: '别人答', turns: 0, toolUses: 0 } }, S2, 2), '', 2)!)
  assert.equal(st.streamBuf, 'abc')
  assert.equal(st.items.length, 0)
  st = reduce(st, toRunEvent(env({ kind: 'run.failed', eventId: 'f', payload: { error: { code: 'E_X', message: '别人的错' } } }, S2, 3), '', 3)!)
  assert.equal(st.items.length, 0, '他会话的 error 不进 items')
  assert.equal(st.lastError, '别人的错', 'lastError 是全局量')
  assert.equal(st.logs.length, 1, 'run.failed 的 ⚠ 行照旧进日志')
})

test('FIX-17 ②: 他会话的 approval.required 不进 items, 但 approval 对象(胶囊 / 通知)照旧置位; approval.done 不动 items', () => {
  let st = newChatState()
  st = reduce(st, toRunEvent(env({ kind: 'approval.required', eventId: 'ap1', payload: { approvalId: 'apv-9', tool: 'harmony_install', argsPreview: '{}', risk: 'r' } }, S2, 1), '', 1)!)
  assert.equal(st.items.length, 0, '他会话审批卡不进 items')
  assert.ok(st.approval !== null, 'approval 对象照旧(Windows pendingApprovals + Toast)')
  assert.equal(st.approval!.name, '')  // approval 对象 name 取 ev.name(信封顶层), 与卡片 tool 名无关 — 只断言对象存在
  // 当前会话自己有一张未决定的卡 → 他会话的 done 不该把它置决定
  st = newChatState()
  st = reduce(st, toRunEvent(env({ kind: 'approval.required', eventId: 'ap2', payload: { approvalId: 'apv-mine', tool: 'write_file', argsPreview: '{}' } }, S1, 1), S1, 1)!)
  st = reduce(st, toRunEvent(env({ kind: 'approval.done', eventId: 'ap3', payload: { approvalId: 'apv-other', granted: false } }, S2, 2), '', 2)!)
  const card = st.items.find((i) => i.kind === 'approval') as { decided: boolean | null } | undefined
  assert.ok(card !== undefined)
  assert.equal(card!.decided, null, '他会话的 done 不该决定我的卡')
  assert.equal(st.approval, null, 'approval.done 照旧清 approval(Windows 不门控)')
})

test('FIX-17 ②: 从新建会话发送后自动切到新会话 → 新 sid 的事件照常归并(回合照常显示)', () => {
  const NEW = 'sess-newsession1'
  let st = newChatState()
  // 切换后 startSse(NEW): toRunEvent 以 NEW 为 currentSession
  st = reduce(st, toRunEvent(env({ kind: 'run.started', eventId: 'r', payload: { task: '你好' } }, NEW, 1), NEW, 1)!)
  st = reduce(st, toRunEvent(env({ kind: 'tool.started', eventId: 't1', payload: { name: 'read_file', argsPreview: '{}' } }, NEW, 2), NEW, 2)!)
  st = reduce(st, toRunEvent(env({ kind: 'tool.completed', eventId: 't1c', payload: { name: 'read_file', outputPreview: 'ok' } }, NEW, 3), NEW, 3)!)
  st = reduce(st, toRunEvent(env({ kind: 'run.completed', eventId: 'c', payload: { text: '答', turns: 1, toolUses: 1 } }, NEW, 4), NEW, 4)!)
  assert.deepEqual(st.items.map((i) => i.kind), ['user', 'tool', 'assistant', 'turnsum'])
  const tool = st.items.find((i) => i.kind === 'tool') as { outputPreview?: string }
  assert.equal(tool.outputPreview, 'ok')
})

test('FIX-17 ② 回归锁: Sidebar.openSession 必须 store.startSse(id) — 门控后不重订阅则侧栏打开已有会话恒空态', () => {
  // 旧 reducer「当前会话为空时全部放行」掩盖了 openSession 不重开 SSE 的缺口(7a85981 已记 openSessionReq 无消费者);
  // ② 把缺口关掉后, 从侧栏打开已有会话 chat.sessionId 停在 '' → 该会话全部事件被 inView 挡掉。
  // Windows openSession(App.tsx L516-524) = setActiveSession + 清 items + 加载预览 → 深开鸿等价 = startSse(id)(newChatState + replayHistory)。
  const src = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../entry/src/main/ets/pages/Sidebar.ets'), 'utf8')
  const m = /private openSession\(id: string[^)]*\): void \{([\s\S]*?)\n  \}/.exec(src)
  assert.ok(m !== null, 'Sidebar.openSession 应存在')
  assert.ok(/this\.store\.startSse\(id\)/.test(m![1]!), 'openSession 体内应调 this.store.startSse(id)')
})
