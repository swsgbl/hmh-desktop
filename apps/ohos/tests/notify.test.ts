/**
 * #19 通知去重纯逻辑(与 ArkTS Notify.ets 同构)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'

function notifyIdFor(toolName: string): number {
  let h = 0
  for (let i = 0; i < toolName.length; i++) {
    h = (h * 31 + toolName.charCodeAt(i)) | 0
  }
  return (h >>> 0) % 100000 + 1
}

const DEDUP_WINDOW_MS = 10_000

function shouldNotify(id: number, now: number, lastSent: Map<number, number>): { shouldPublish: boolean; notifyId: number } {
  const prev = lastSent.get(id)
  if (prev !== undefined && now - prev < DEDUP_WINDOW_MS) {
    return { shouldPublish: false, notifyId: id }
  }
  lastSent.set(id, now)
  return { shouldPublish: true, notifyId: id }
}

test('notifyIdFor: 稳定正整数且不同工具不同 id(大概率)', () => {
  const a = notifyIdFor('run_command')
  const b = notifyIdFor('run_command')
  const c = notifyIdFor('write_file')
  assert.ok(Number.isInteger(a) && a > 0 && a <= 100000)
  assert.equal(a, b)           // 稳定
  assert.notEqual(a, c)        // 不同工具不同 id(1e5 空间碰撞概率可忽略)
})

test('shouldNotify: 10s 窗口内同 id 去重,过期放行', () => {
  const m = new Map<number, number>()
  const r1 = shouldNotify(42, 1000, m)
  assert.equal(r1.shouldPublish, true)
  const r2 = shouldNotify(42, 1000 + 9999, m)   // 窗口内
  assert.equal(r2.shouldPublish, false)
  const r3 = shouldNotify(42, 1000 + 10_001, m) // 恰过期
  assert.equal(r3.shouldPublish, true)
  const r4 = shouldNotify(43, 1000, m)          // 不同 id 不受影响
  assert.equal(r4.shouldPublish, true)
})

/** O3-12 A14: 通知规则纯函数(与 Notify.ets notifyPlan 同构; Windows electron/main/index.ts L148-155) */
type NotifyPlan = { publish: boolean; id: number; titleKey: string; bodyKey: string; arg: string }
function notifyPlan(kind: string, focused: boolean, name: string, sessionId: string): NotifyPlan {
  if (kind === 'approval.required') {
    const arg = name === '' ? '操作' : name
    return { publish: true, id: notifyIdFor('approval:' + arg), titleKey: 'notify.approvalTitle', bodyKey: 'notify.approvalBody', arg }
  }
  if (kind !== 'run.completed' && kind !== 'run.failed') {
    return { publish: false, id: 0, titleKey: '', bodyKey: '', arg: '' }
  }
  if (focused) {
    return { publish: false, id: 0, titleKey: '', bodyKey: '', arg: '' }
  }
  const done = kind === 'run.completed'
  return {
    publish: true,
    id: notifyIdFor('run:' + sessionId),
    titleKey: done ? 'notify.doneTitle' : 'notify.failTitle',
    bodyKey: done ? 'notify.doneBody' : 'notify.failBody',
    arg: sessionId,
  }
}

test('O3-12 notifyPlan: approval.required 必弹(前台后台都弹), 空名 → 「操作」', () => {
  const fg = notifyPlan('approval.required', true, 'run_command', 's1')
  const bg = notifyPlan('approval.required', false, 'run_command', 's1')
  assert.equal(fg.publish, true)
  assert.equal(bg.publish, true)
  assert.equal(fg.titleKey, 'notify.approvalTitle')
  assert.equal(fg.bodyKey, 'notify.approvalBody')
  assert.equal(fg.arg, 'run_command')
  assert.equal(fg.id, bg.id)          // 去重 id 只看工具名
  const anon = notifyPlan('approval.required', false, '', 's1')
  assert.equal(anon.arg, '操作')
})

test('O3-12 notifyPlan: run.completed / run.failed 仅应用不在前台时弹; 标题/正文键对齐 Windows', () => {
  assert.equal(notifyPlan('run.completed', true, '', 's1').publish, false)
  assert.equal(notifyPlan('run.failed', true, '', 's1').publish, false)
  const done = notifyPlan('run.completed', false, '', 's1')
  const fail = notifyPlan('run.failed', false, '', 's1')
  assert.equal(done.publish, true)
  assert.equal(fail.publish, true)
  assert.equal(done.titleKey, 'notify.doneTitle')   // 「HMH 任务完成」
  assert.equal(done.bodyKey, 'notify.doneBody')
  assert.equal(fail.titleKey, 'notify.failTitle')   // 「HMH 任务失败」
  assert.equal(fail.bodyKey, 'notify.failBody')
  assert.equal(done.arg, 's1')
  assert.equal(done.id, fail.id)      // 同会话同 id → 新内容覆盖旧通知(Windows 行为)
})

test('O3-12 notifyPlan: 未知事件不发', () => {
  const x = notifyPlan('log.line', false, '', 's1')
  assert.equal(x.publish, false)
  assert.equal(x.id, 0)
})
