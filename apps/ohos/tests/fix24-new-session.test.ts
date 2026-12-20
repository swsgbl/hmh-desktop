/**
 * FIX-24 ② 演示态「新建会话」纯状态单测(只增不减)
 * 运行: node --import tsx --test apps/ohos/tests/fix24-new-session.test.ts
 *
 * 背景(设备实证 2026-12-06): 演示模式打开种子会话 demo-out → 点「新建会话」→ 侧栏占位行 ✓ 但流区仍是种子 4 条。
 * 真因: AppStore.startSse 换 this.chat = newChatState(id) 后不 notifyChat(); WorkspacePane 的 chat 只在
 *       onChatState 回调里更新 → 一直持上一会话的 chat 对象。真实内核靠 SSE onOpen 的 state 帧顺带刷新才掩盖。
 * Windows 基准: App.tsx L518 / L552 setItems([]) 同步生效, 视图立即清空。
 * 本文件用 ts 孪生复刻 startSse 的时序(换 chat → notify → 回放), 锁住「新建后视图拿到空流」。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DemoRuntime, demoReplay } from '../demo-runtime.ts'
import { toRunEvent, reduce, newChatState } from './reducer-core.ts'
import { newLocalSessionId, withLocalPlaceholder } from './session-list.ts'
import type { ChatState, RunEvent } from './reducer-core.ts'
import type { SessionRow } from './session-list.ts'

/** AppStore.handleFrame 的孪生: 演示信封 → reduce(只保留 items 相关语义) */
function feed(st: ChatState, env: Record<string, Object>, seq: number): ChatState {
  const raw = { id: String(env['seq'] ?? seq), event: 'hmh', data: env }
  const ev = toRunEvent(raw as any, st.sessionId, seq)
  return ev === null ? st : reduce(st, ev)
}

/** AppStore.startSse 演示分支的孪生(仅状态部分): 换 chat → notify → 回放
 *  回放 = 演示 sessionDetail 对 demo-out 推 demoSeedFrames 4 帧(.ets L697-703, 经 onEmit → handleFrame);
 *  其它 id 不在 touched 表 → 404 → catch 不动 items(孪生: 只有 demo-out 回放)。*/
function startSseDemo(sessionId: string, view: { chat: ChatState }): ChatState {
  let st = Object.assign(newChatState(), { sessionId }) as ChatState
  const notify = (): void => { view.chat = st }
  notify()   // ← FIX-24 ② 修复点: 换 chat 后立即广播(此前缺失 → 视图残留上一会话)
  let seq = 0
  // .ets L694: has(id) 为假 → 404(不回放); 种子会话只有 demo-out 在 touched 表
  const frames = sessionId === 'demo-out' ? demoReplay(sessionId) : []
  for (const env of frames) {
    const next = feed(st, env as Record<string, Object>, seq++)
    if (next !== st) { st = next; notify() }
  }
  return st
}

const row = (id: string, updatedAt: number): SessionRow => ({ id, title: id, workspace: '', running: false, failed: false, turns: 0, pinned: false, updatedAt })

test('FIX-24 ②: 演示态 打开 demo-out → 新建会话 → 视图拿到空流(items 为空), 占位行在列表顶部', async () => {
  const rt = DemoRuntime.withFakeClock()
  const view: { chat: ChatState } = { chat: Object.assign(newChatState(), { sessionId: '' }) as ChatState }
  // 1) 打开种子会话: sessionDetail 回放 4 帧 → 视图 items 非空
  startSseDemo('demo-out', view)
  assert.equal(view.chat.sessionId, 'demo-out')
  assert.ok(view.chat.items.length > 0, '种子会话回放后流区应有内容')
  // 2) 新建会话(Windows App.tsx L546-556): 本地占位 id + setActiveSession + setItems([])
  const id = newLocalSessionId(1762300000000)
  assert.ok(id.startsWith('web-'))
  startSseDemo(id, view)
  assert.equal(view.chat.sessionId, id)
  assert.equal(view.chat.items.length, 0, '新建后视图流区必须为空(Windows setItems([]))')
  // 3) 占位行在列表顶部且 = 当前会话(FIX-7 withLocalPlaceholder)
  const rows = [row('demo-hello', 3), row('demo-out', 2), row('demo-notes', 1)]
  const withPh = withLocalPlaceholder(rows, id, '新会话', 'C:\\demo', 1762300000000)
  assert.equal(withPh[0].id, id)
  assert.equal(withPh[0].title, '新会话')
  assert.equal(withPh.length, rows.length + 1)
  // 服务端列表不含占位 id(整表替换后占位自然消失 = Windows refreshSessions(null))
  const list = await rt.getJson('/api/sessions?limit=50') as Record<string, Object>
  assert.ok(!(list['sessions'] as Record<string, Object>[]).some((s) => s['id'] === id))
})

test('FIX-24 ②: 新会话 id 不在演示 touched 表 → sessionDetail 404(回放不落帧、不抛未捕获)', async () => {
  const rt = DemoRuntime.withFakeClock()
  let emitted = 0
  rt.onEmit = (): void => { emitted++ }
  await assert.rejects(rt.getJson('/api/sessions/' + newLocalSessionId(1762300000000)))
  assert.equal(emitted, 0)
})

test('FIX-24 ②: AppStore.startSse 换 chat 后立即 notifyChat()(源码锁, 防回归)', () => {
  const ets = readFileSync(new URL('../entry/src/main/ets/model/AppStore.ets', import.meta.url), 'utf8')
  const i = ets.indexOf('this.chat = newChatState(sessionId)')
  assert.ok(i > 0)
  const j = ets.indexOf('this.notifyChat()', i)
  assert.ok(j > 0, 'newChatState 之后必须 notifyChat')
  // 先清空再回放: notifyChat 在 replayHistory 之前
  const k = ets.indexOf('this.replayHistory(sessionId)', i)
  assert.ok(k > 0 && j < k, 'notifyChat 必须在 replayHistory 之前(Windows setItems([]) → sessionPreview 同序)')
})
