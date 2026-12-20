/**
 * 发消息之后到第一段内容之前的反馈(LOC-F3a = Windows WFB1 的 apps/desktop/renderer/src/run-feedback.ts):
 * 等待占位、排队、思考块的状态判定。只放判定,不碰界面;AppStore / Reducer 按这里的纯函数改会话流,StreamItemsView 只负责画。
 * 规则全文见简报 .hm-tmp/wfb1-win/brief-apple-wfb1.md 的 §3 与 §4.1。
 * 与 Windows 的差别只在写法上(ArkTS 严苛模式):不用对象展开;WaitAction 由判别联合收成一个类;「还没有结束时刻」用 -1 表示。
 */
import { StreamItem, cloneStreamItem } from './stream-items-ets.ts'

/* ---- 等待占位 ---- */

/** 等了这么久还没来第一段内容,状态文字从「正在连接模型…」换成「模型响应较慢,已等待 N 秒…」。 */
export const SLOW_AFTER_MS: number = 5000
/** 排队中收到运行结束之后,再等这么久任务还没开始,就当内核没排上:撤下占位与「排队中」标记。 */
export const QUEUE_FALLBACK_MS: number = 3000
/** 用户点了停止之后这么久内的运行失败,都按「已停止」说(内核的停止措辞不可知)。 */
export const STOP_GRACE_MS: number = 15000

/** 等待状态(每个会话视图一个;切换 / 新建会话时清空)。 */
export interface WaitState {
  /** 发送原文:内核回显的 task 以它结尾,据此认出是同一条。 */
  text: string
  /** 内核把这条任务排了队(POST /api/task 返回 queued:true):轮到它开始之前不计时。 */
  queued: boolean
  /** 开始等的时刻;排队中的任务在 run.started 到达时才起算。 */
  since: number
}

export type WaitPhase = 'queued' | 'connecting' | 'slow'

/** 占位此刻的状态与已等待秒数。 */
export interface WaitLabel {
  phase: WaitPhase
  seconds: number
}

/** 等待状态机的动作:用户点了发送(sent)/ 内核答复这条任务在排队(queued)/ 一个运行开始了(started)/ 第一段内容到了(content)/ 运行结束(ended)/ 换会话、用户点了停止、排队的任务始终没开始(reset)。 */
export type WaitActionType = 'sent' | 'queued' | 'started' | 'content' | 'ended' | 'reset'

/**
 * 等待状态机的输入。Windows 是判别联合(每种动作带各自的字段);ArkTS 严苛模式下收成一个类:
 * sent 用 text / now;started 用 text(内核回显的 task)/ now;其余只用 type。
 */
export class WaitAction {
  type: WaitActionType = 'reset'
  text: string = ''
  now: number = 0
}

export function waitAction(type: WaitActionType, text: string = '', now: number = 0): WaitAction {
  const a = new WaitAction()
  a.type = type
  a.text = text
  a.now = now
  return a
}

function mkWait(text: string, queued: boolean, since: number): WaitState {
  const w: WaitState = {
    text: text,
    queued: queued,
    since: since
  }
  return w
}

export function reduceWait(wait: WaitState | null, action: WaitAction): WaitState | null {
  if (action.type === 'sent') {
    return mkWait(action.text, false, action.now)
  }
  if (action.type === 'queued') {
    return wait === null ? null : mkWait(wait.text, true, wait.since)
  }
  if (action.type === 'started') {
    if (wait !== null && isEchoOf(action.text, wait.text)) {
      return wait.queued ? mkWait(wait.text, false, action.now) : wait
    }
    return mkWait(action.text, false, action.now)
  }
  if (action.type === 'content') {
    return null
  }
  if (action.type === 'ended') {
    return wait !== null && wait.queued ? wait : null
  }
  return null
}

/** 占位此刻的状态与已等待秒数。 */
export function waitLabel(wait: WaitState, now: number): WaitLabel {
  let phase: WaitPhase = 'connecting'
  if (wait.queued) {
    phase = 'queued'
  } else if (now - wait.since >= SLOW_AFTER_MS) {
    phase = 'slow'
  }
  const label: WaitLabel = {
    phase: phase,
    seconds: elapsedSeconds(wait.since, now)
  }
  return label
}

/** 已等待的整秒数(不小于 0)。 */
export function elapsedSeconds(since: number, now: number): number {
  return Math.max(0, Math.floor((now - since) / 1000))
}

/** 内核回显的 task 是不是这一条(附件 / 图片任务由内核加了前缀,所以认"以原文结尾")。 */
export function isEchoOf(task: string, text: string): boolean {
  return text !== '' && task.endsWith(text)
}

/** POST /api/task 的答复里内核是否声明这条任务在排队。 */
export function isQueuedReply(reply: Object | null | undefined): boolean {
  if (reply === null || reply === undefined || typeof reply !== 'object') {
    return false
  }
  return (reply as Record<string, Object>)['queued'] === true
}

/** run.started 回流时找自己刚发的那条用户消息:从末尾往前,第一条本窗口发的消息与 task 对得上就是它。 */
export function findEcho(items: StreamItem[], task: string): StreamItem | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]
    if (it.kind !== 'user' || it.sent === '') {
      continue
    }
    return isEchoOf(task, it.sent) ? it : null
  }
  return null
}

/* ---- 思考块 ---- */

/** 思考文本的保留上限(与正文同一量级:只留最近的,免得长思考拖慢渲染)。 */
const THINKING_CAP = 40000

/** 思考增量:接在末尾那块还在进行的思考上;末尾不是(或已经结束)就另起一块。 */
export function appendThinking(items: StreamItem[], chunk: string, now: number): StreamItem[] {
  const last: StreamItem | null = items.length > 0 ? items[items.length - 1] : null
  if (last !== null && last.kind === 'thinking' && last.thinkEndedAt < 0) {
    const n = cloneStreamItem(last)
    n.text = (last.text + chunk).slice(-THINKING_CAP)
    const arr = items.slice(0, items.length - 1)
    arr.push(n)
    return arr
  }
  const it = new StreamItem()
  it.kind = 'thinking'
  it.id = `think-${now.toString(36)}-${items.length}`
  it.text = chunk
  it.thinkStartedAt = now
  const out = items.slice()
  out.push(it)
  return out
}

/** 末尾那块还在进行的思考到此结束(正文、工具、审批、运行结束都算);没有就不动,原数组原样返回。 */
export function closeThinking(items: StreamItem[], now: number): StreamItem[] {
  const last: StreamItem | null = items.length > 0 ? items[items.length - 1] : null
  if (last === null || last.kind !== 'thinking' || last.thinkEndedAt >= 0) {
    return items
  }
  const n = cloneStreamItem(last)
  n.thinkEndedAt = now
  const arr = items.slice(0, items.length - 1)
  arr.push(n)
  return arr
}

/** 往会话流里加一条非思考的条目:先把末尾那块还在进行的思考收尾,思考永远排在它之后的正文上方。 */
export function appendItem(items: StreamItem[], item: StreamItem, now: number): StreamItem[] {
  const arr = closeThinking(items, now).slice()
  arr.push(item)
  return arr
}

/** 思考块折叠预览用的最新一行(去首尾空白、跳过空行);没有内容给空串。 */
function lastLine(text: string): string {
  const lines = text.split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim()
    if (line !== '') {
      return line
    }
  }
  return ''
}

/** 折叠成一行时的预览:最新一行思考;超过 max 个字就留末尾(最新的部分),前面加省略号。 */
export function thinkingPreview(text: string, max: number = 80): string {
  const line = lastLine(text)
  const chars: string[] = Array.from<string>(line)
  return chars.length <= max ? line : '…' + chars.slice(chars.length - max).join('')
}

/** 「思考了 N 秒」的 N:不足 1 秒按 1 秒算;endedAt < 0 = 还在进行,按 now 算。 */
export function thinkingSeconds(startedAt: number, endedAt: number, now: number): number {
  return Math.max(1, Math.round(((endedAt >= 0 ? endedAt : now) - startedAt) / 1000))
}
