/**
 * FIX-20 ②: 首次启动(未配置地址)时工具栏与检查器的连接状态一致。
 *
 * 根因: Bootstrap.ets 的 isDemo() 分支直接 return, 没走 startSse('') 的演示分支 → hostState 从未置 ready →
 *       工具栏「● Host not connected」, 而检查器经 api()(假运行时)拿到 /api/state 显示「Connected / fake-0.0.0」。
 * 修法: 启动三分支抽成 bootstrapPlan(同构 FirstRun.ets), demo 分支统一 startSse('')(与 enterDemo 同一条初始化)。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { bootstrapPlan } from './first-run.ts'

const boot = readFileSync(new URL('../entry/src/main/ets/model/Bootstrap.ets', import.meta.url), 'utf8')
const firstRunEts = readFileSync(new URL('../entry/src/main/ets/model/FirstRun.ets', import.meta.url), 'utf8')
const appStore = readFileSync(new URL('../entry/src/main/ets/model/AppStore.ets', import.meta.url), 'utf8')

test('FIX-20 bootstrapPlan: 首启(baseUrl==="") → demo(与 Windows 一样启动即连宿主, 假宿主也算已连接)', () => {
  assert.equal(bootstrapPlan(false, ''), 'demo')
  assert.equal(bootstrapPlan(false, 'http://127.0.0.1:7788'), 'reconnect')
})

test('FIX-20 bootstrapPlan: 演示开关开着 → demo, 不管地址有没有', () => {
  assert.equal(bootstrapPlan(true, ''), 'demo')
  assert.equal(bootstrapPlan(true, 'http://192.168.1.2:7788'), 'demo')
})

test('FIX-20 bootstrapPlan: 已配置地址 → reconnect(健康检查 + 自动重连路径不变)', () => {
  assert.equal(bootstrapPlan(false, 'http://192.168.161.1:7788'), 'reconnect')
})

test('FIX-20 FirstRun.ets 与 tests/first-run.ts 同构(函数体逐字)', () => {
  const tsSrc = readFileSync(new URL('./first-run.ts', import.meta.url), 'utf8')
  const pick = (s: string): string => {
    const i = s.indexOf('export function bootstrapPlan(')
    assert.ok(i >= 0, '缺 bootstrapPlan')
    return (s.slice(i, s.indexOf('\n}', i)) + '\n}').replace(/\r/g, '')
  }
  assert.equal(pick(firstRunEts), pick(tsSrc))
})

test('FIX-20 Bootstrap.ets: demo 分支调 startSse(\'\'), 不再裸 return(首启 hostState 置 ready 的唯一来源)', () => {
  const i = boot.indexOf("if (plan === 'demo') {")
  assert.ok(i >= 0, 'Bootstrap 缺 demo 分支')
  const body = boot.slice(i, boot.indexOf('\n  }', i))
  assert.ok(body.includes("store.startSse('')"), 'demo 分支必须 startSse(\'\')')
  const before = body.slice(0, body.indexOf("store.startSse('')"))
  assert.ok(!/^\s*return\b/m.test(before), 'demo 分支不得在 startSse 之前 return')
})

test('FIX-20 Bootstrap.ets: 决策只经 bootstrapPlan, 不再有 baseUrl===\'\' 裸分支(防回退成两套判断)', () => {
  assert.ok(boot.includes('bootstrapPlan(store.isDemo(), store.baseUrl)'), 'Bootstrap 必须经 bootstrapPlan')
  assert.ok(!boot.includes("if (store.baseUrl === '') {"), 'Bootstrap 不得保留裸 baseUrl===\'\' 分支')
})

test('FIX-20 AppStore.startSse 演示分支 → notifySse(true) → hostState=ready(工具栏与检查器同源的既有路径, 锁住)', () => {
  const i = appStore.indexOf('  startSse(sessionId: string): void {')
  assert.ok(i >= 0, '缺 startSse')
  const d = appStore.indexOf('    if (this.isDemo()) {', i)
  const s = appStore.indexOf('    const sse = new SseClient(', d)
  assert.ok(d >= 0 && s > d, '缺演示分支 / 真实 SSE 分支')
  const demoBranch = appStore.slice(d, s)
  assert.ok(demoBranch.includes("this.notifySse(true, '')"), '演示分支必须 notifySse(true)')
  assert.ok(demoBranch.includes("'127.0.0.1:50171'"), '演示分支 hostAddr = 127.0.0.1:50171(Windows tooltip)')
  const notify = appStore.slice(appStore.indexOf('  private notifySse('))
  assert.ok(notify.includes("connected ? 'ready' : 'off'"), 'notifySse 必须写 hostState ready/off')
})
