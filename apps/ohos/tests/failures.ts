/**
 * 运行失败的归类与合成(LOC-F3a = Windows WFB1 的 apps/desktop/renderer/src/failures.ts):内核的原始错误串换成一句人话当标题,
 * 原文只留在「查看详情」里;同一个运行里接连到来的多条失败(主错误 + 子进程的内部警告)合成一张卡。
 * 纯函数,不碰界面。正则与先后顺序逐字照 Windows(规则见简报 .hm-tmp/wfb1-win/brief-apple-wfb1.md §4.2);文案在 I18n.ets 的 stream.errKind.*。
 * 与 Windows 的差别只在写法上(ArkTS 严苛模式):查表用 Map 不用对象字面量;FailureEntry / 入参收成类。
 */
import { closeThinking } from './run-feedback.ts'
import { StreamItem, FailureEntry, cloneStreamItem } from './stream-items-ets.ts'

export type FailureKind = 'rate_limited' | 'unreachable' | 'invalid_url' | 'stopped' | 'send_failed' | 'failed'

// 限流:只认明确的 HTTP 状态写法——裸的 429 会撞上堆栈里的行号(at main.js:429:17)
const RATE_LIMITED: RegExp = /\bHTTP\s*\/?\s*429\b|\bstatus(?:\s*code)?\s*[:=]?\s*429\b|\bcode\s*[:=]\s*429\b|\(429\)|429\s+Too Many|rate[\s_-]?limit|too many requests|限流|请求过于频繁/i
// 连不上:Node 的网络错误码 + 内核 provider.ts 的两句固定提示(transientHint:"the connection was cut mid-response" /
// "the provider stopped sending data (idle/timeout)")。连接中途被断开的原文在 undici 下是 "terminated",
// 在深开鸿版内核的 node:http 传输下是 "fetch failed terminated" —— 两种都要认。
const UNREACHABLE: RegExp = /fetch failed|unreachable|connection was cut|stopped sending data|no response body|\bterminated\b|premature close|ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|EPIPE|UND_ERR|socket hang up|other side closed|connection(?:\s+was)?\s+(?:closed|reset|ended|aborted)|连接(?:被|已)?(?:断开|中断|重置)|无法连接|连不上|网络不通/i
// 地址无效:只认 provider 发出的(工具自己的地址写错不算模型没配置好)
const INVALID_URL: RegExp = /\bprovider:[\s\S]*\bInvalid URL\b/i
const STOPPED_TEXT: RegExp = /stopped by user|user (?:stop|abort|interrupt|cancel)|\b(?:interrupted|cancelled|canceled|aborted)\b|AbortError|主动停止|已停止|已取消|用户(?:中断|停止|取消)/i
// 内核对"调用方取消了请求"的固定措辞(provider.ts:134、:208):后面可能跟着 terminated / fetch failed,但它是停,不是连不上
const CANCELLED_BY_CALLER: RegExp = /request aborted \(external signal\)/i
// 超时导致的 aborted 不是用户停的
const TIMED_OUT: RegExp = /time[\s-]?d?out|超时/i
// 内核子进程的内部警告(对用户没有意义):并进前一张卡的详情
const INTERNAL_WARNING: RegExp = /^task child exit \d+\b|\(jitless\/no-wasm\)|using node:http transport/i
/** 一张卡最多并进多少条失败(内核连续吐错时不让卡片无限长)。 */
const MAX_CARD_FAILURES = 8

/** 错误码本身就把类别说清楚时的归类(错误码笼统的 UNKNOWN / RUNTIME_CRASHED 不在表里,靠原文)。 */
const BY_CODE: Map<string, FailureKind> = new Map<string, FailureKind>()
BY_CODE.set('SEND_FAILED', 'send_failed')
BY_CODE.set('INVALID_URL', 'invalid_url')
BY_CODE.set('RATE_LIMITED', 'rate_limited')
BY_CODE.set('TOO_MANY_REQUESTS', 'rate_limited')
BY_CODE.set('UNREACHABLE', 'unreachable')
BY_CODE.set('ECONNREFUSED', 'unreachable')
BY_CODE.set('ENOTFOUND', 'unreachable')
BY_CODE.set('ECONNRESET', 'unreachable')
BY_CODE.set('EHOSTUNREACH', 'unreachable')
BY_CODE.set('ENETUNREACH', 'unreachable')
BY_CODE.set('ETIMEDOUT', 'unreachable')
BY_CODE.set('CANCELLED', 'stopped')
BY_CODE.set('CANCELED', 'stopped')
BY_CODE.set('INTERRUPTED', 'stopped')
BY_CODE.set('ABORTED', 'stopped')
BY_CODE.set('STOPPED', 'stopped')
BY_CODE.set('USER_CANCELLED', 'stopped')
BY_CODE.set('USER_STOPPED', 'stopped')

/**
 * 失败归到哪一类:按原文归类,错误码兜底。
 * 先后:地址无效 → 限流 → 调用方取消(内核原话,算已停止)→ 连不上 → 已停止 → 其余。
 * userStopped = 用户刚点了停止——内核怎么措辞"被停止"并不可知,以界面自己的动作为准。
 */
export function classifyFailure(message: string | null | undefined, code: string | null | undefined, userStopped: boolean = false): FailureKind {
  const m = message ?? ''
  const byCode = BY_CODE.get((code ?? '').trim().toUpperCase())
  if (byCode === 'send_failed') {
    return byCode
  }
  if (INVALID_URL.test(m) || byCode === 'invalid_url') {
    return 'invalid_url'
  }
  if (RATE_LIMITED.test(m) || byCode === 'rate_limited') {
    return 'rate_limited'
  }
  if (CANCELLED_BY_CALLER.test(m)) {
    return 'stopped'
  }
  if (UNREACHABLE.test(m) || byCode === 'unreachable') {
    return 'unreachable'
  }
  if (userStopped || byCode === 'stopped' || (STOPPED_TEXT.test(m) && !TIMED_OUT.test(m))) {
    return 'stopped'
  }
  return 'failed'
}

export function isInternalWarning(message: string): boolean {
  return INTERNAL_WARNING.test(message)
}

// 越靠前越能说明问题:内部警告说了不算,几条里最具体的那一类当标题
const RANK: Map<FailureKind, number> = new Map<FailureKind, number>()
RANK.set('invalid_url', 0)
RANK.set('rate_limited', 0)
RANK.set('unreachable', 0)
RANK.set('send_failed', 0)
RANK.set('stopped', 1)
RANK.set('failed', 2)

/** 一张卡(可能并了几条失败)的标题归哪一类。 */
export function failureKind(failures: FailureEntry[], userStopped: boolean = false): FailureKind {
  const real: FailureEntry[] = failures.filter((f: FailureEntry): boolean => !isInternalWarning(f.message))
  const use: FailureEntry[] = real.length > 0 ? real : failures
  let best: FailureKind = 'failed'
  for (const f of use) {
    const k = classifyFailure(f.message, f.code, userStopped)
    if ((RANK.get(k) as number) < (RANK.get(best) as number)) {
      best = k
    }
  }
  return best
}

/** 新到的一次运行失败(run.failed 的一帧,或本窗口自己的发送失败);failures 至少一条。 */
export class FailureIncoming {
  id: string = ''
  sessionId: string = ''
  runId: string = ''
  failures: FailureEntry[] = []
  stopped: boolean = false
}

/** 新到的失败并进前一张卡:同一会话,且(是内部警告,或与前一张卡是同一个运行)。 */
function mergesInto(prev: StreamItem, next: FailureIncoming): boolean {
  if (prev.sessionId !== next.sessionId || prev.failures.length >= MAX_CARD_FAILURES) {
    return false
  }
  for (const f of next.failures) {
    if (isInternalWarning(f.message)) {
      return true
    }
  }
  return next.runId !== '' && prev.runId === next.runId
}

/** run.failed:接连到来的失败并进末尾那张卡;否则新开一张(先收尾末尾的思考块)。 */
export function appendFailure(items: StreamItem[], next: FailureIncoming, now: number): StreamItem[] {
  const last: StreamItem | null = items.length > 0 ? items[items.length - 1] : null
  if (last !== null && last.kind === 'error' && mergesInto(last, next)) {
    const merged = cloneStreamItem(last)
    merged.failures = last.failures.concat(next.failures)
    const arr = items.slice(0, items.length - 1)
    arr.push(merged)
    return arr
  }
  const card = new StreamItem()
  card.kind = 'error'
  card.id = next.id
  card.sessionId = next.sessionId
  card.runId = next.runId
  card.failures = next.failures
  card.stopped = next.stopped
  const out = closeThinking(items, now).slice()
  out.push(card)
  return out
}
