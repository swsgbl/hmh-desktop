/**
 * 纯逻辑:事件归约器(与 entry/ets/core/Reducer.ets 同构)
 * 双协议:LAN 旧事件名 + hmh 信封(event:hmh, data 含 kind/schemaVersion/eventId)
 * 职责:RawEvent → RunEvent;eventId 去重;sessionId 过滤(空=全局)
 */
import { SseFramer } from './sse-framer'

import type { StreamItem } from './stream-items.ts'

export type RunEventKind =
  | 'state' | 'run.started' | 'run.completed' | 'run.failed' | 'delta' | 'line'
  | 'tool.started' | 'tool.completed' | 'approval.required' | 'approval.done' | 'queued' | 'ignored'

export interface RawEvent {
  id: string
  event: string
  data: any
}

export interface RunEvent {
  eventId: string
  seq: number
  kind: RunEventKind
  sessionId: string
  name: string
  text: string
  extra: any
  inView: boolean     // FIX-17: 事件会话 === 当前会话(或无 sid); false → 不归并进 items
}

export interface ChatState {
  running: boolean
  queuePosition: number
  messages: { role: string, text: string, tools: string[] }[]
  streamBuf: string
  approval: { name: string, args: any, sessionId: string } | null
  lastFinalText: string
  lastError: string
  lastEventSeq: number
  seen: Set<string>
  logs: { sid: string, text: string }[]   // FIX-5 D6: runtime line 流(最近 200), 行 = sid 前 10 位 + 文本
  items: StreamItem[]      // v7 O3-10: 七类 Item 单一交错列表
  runId: string
  lastSentText: string
}

export function newChatState(): ChatState {
  return {
    running: false, queuePosition: 0, messages: [], streamBuf: '',
    approval: null, lastFinalText: '', lastError: '', lastEventSeq: 0, seen: new Set(), logs: [],
    items: [], runId: '', lastSentText: ''
  }
}

// ---- hmh 信封 kind 映射(方案 B 双协议之一) ----
const ENVELOPE_KIND: Record<string, RunEventKind> = {
  'run.started': 'run.started',
  'run.completed': 'run.completed',
  'run.failed': 'run.failed',
  'delta': 'delta',
  'line': 'line',
  'tool.started': 'tool.started',
  'tool.completed': 'tool.completed',
  'approval.required': 'approval.required',
  'approval.done': 'approval.done',
  'artifact.created': 'artifact.created',
  'queued': 'queued',
  'state': 'state'
}

/**
 * RawEvent → RunEvent。null 表示解析失败/忽略。
 * 会话过滤:ev.data.sessionId 存在且 ≠ 当前会话 且事件非全局 → null
 */
export function toRunEvent(raw: RawEvent, currentSession: string, seqFallback: number): RunEvent | null {
  const d = raw.data || {}
  const sid = typeof d.sessionId === 'string' ? d.sessionId : ''
  const seq = raw.id !== '' && /^\d+$/.test(raw.id) ? parseInt(raw.id) : seqFallback

  // 全局事件白名单(无 sessionId 也放行)
  const globalKinds = new Set(['state', 'hello'])
  let kind: RunEventKind = 'ignored'
  let name = ''
  let text = ''
  let eventId = ''

  if (raw.event === 'hmh') {
    // hmh 信封协议(desktop 桥模式)
    const k = typeof d.kind === 'string' ? d.kind : ''
    if (!(k in ENVELOPE_KIND)) return null
    kind = ENVELOPE_KIND[k]
    eventId = typeof d.eventId === 'string' && d.eventId !== '' ? d.eventId : `hmh:${seq}`
    // v7 O3-10: name/text 在 payload 内(与 Reducer.ets 同构), 顶层兼容
    const po = (d.payload !== undefined && d.payload !== null && typeof d.payload === 'object') ? d.payload as Record<string, any> : d
    name = typeof po.name === 'string' ? po.name : (typeof d.name === 'string' ? d.name : '')
    text = typeof po.text === 'string' ? po.text : (typeof d.text === 'string' ? d.text : (typeof d.chunk === 'string' ? d.chunk : ''))
  } else {
    // LAN 旧事件名协议
    switch (raw.event) {
      case 'hello':
      case 'state':
        kind = 'state'
        eventId = `state:${seq}`
        break
      case 'busy':
        kind = d.busy === true ? 'run.started' : 'ignored' // busy:false 的收尾由 final 承担
        eventId = `busy:${seq}`
        break
      case 'delta': {
        // FIX-5 D6(= .ets Reducer / Windows main/index.ts L588-589): k==='line' 的 delta 进日志面板, 不进文本流
        const k = typeof d.k === 'string' ? d.k : 'text'
        kind = k === 'line' ? 'line' : 'delta'
        eventId = `${k === 'line' ? 'line' : 'delta'}:${seq}`
        text = typeof d.chunk === 'string' ? d.chunk : ''
        break
      }
      case 'line':
        kind = 'line'
        eventId = `line:${seq}`
        text = typeof d.text === 'string' ? d.text : ''
        break
      case 'tool':
        kind = 'tool.started'
        eventId = `tool:${seq}`
        name = typeof d.name === 'string' ? d.name : ''
        break
      case 'toolResult':
        kind = 'tool.completed'
        eventId = `toolResult:${seq}`
        name = typeof d.name === 'string' ? d.name : ''
        text = typeof d.preview === 'string' ? d.preview : ''
        break
      case 'approvalReq':
        kind = 'approval.required'
        eventId = `approvalReq:${seq}`
        name = typeof d.name === 'string' ? d.name : ''
        break
      case 'approvalDone':
        kind = 'approval.done'
        eventId = `approvalDone:${seq}`
        name = typeof d.name === 'string' ? d.name : ''
        break
      case 'final':
        kind = 'run.completed'
        eventId = `final:${seq}`
        text = typeof d.text === 'string' ? d.text : ''
        break
      case 'error':
        kind = 'run.failed'
        eventId = `error:${seq}`
        text = typeof d.message === 'string' ? d.message : ''
        break
      case 'queued':
        kind = 'queued'
        eventId = `queued:${seq}`
        break
      default:
        return null
    }
  }

  // 会话过滤:非全局事件且带 sessionId 且「已打开会话」≠ 事件会话 → 丢弃(旧规则保留)
  if (kind !== 'state' && sid !== '' && currentSession !== '' && sid !== currentSession) {
    return null
  }
  // FIX-17 ②(Windows App.tsx L178 inView = env.sessionId === activeRef.current): 没打开会话(新建会话, currentSession='')
  // 时别的会话的事件不再归并进 items / streamBuf / turnItems / messages; running / lastError / lastFinalText / logs 等全局量不受影响。
  // 无 sid 的旧协议事件照旧放行。
  const inView = sid === '' || sid === currentSession
  return { eventId, seq, kind, sessionId: sid, name, text, extra: d, inView }
}


// ---- v7 O3-10: hmh 信封 payload 嵌套(contracts/event.ts); 旧 LAN 字段在顶层 → payload 优先 ----
type Rec = Record<string, any>
function pay(extra: Rec, key: string): any {
  const p = extra.payload
  if (p !== undefined && p !== null && typeof p === 'object' && p[key] !== undefined) return p[key]
  return extra[key]
}
const payStr = (extra: Rec, key: string): string => { const v = pay(extra, key); return typeof v === 'string' ? v : '' }
const payNum = (extra: Rec, key: string): number => { const v = pay(extra, key); return typeof v === 'number' ? v : 0 }
const runIdOf = (extra: Rec): string => (typeof extra.runId === 'string' ? extra.runId : '')
const occurredAtOf = (extra: Rec): string => (typeof extra.occurredAt === 'string' && extra.occurredAt !== '' ? extra.occurredAt : new Date().toISOString())
const mk = (kind: string, id: string): StreamItem => ({ kind, id } as unknown as StreamItem)
function completeTool(items: StreamItem[], name: string, output: string, isErr: boolean, at: string): StreamItem[] {
  const arr = items.slice()
  for (let i = arr.length - 1; i >= 0; i--) {
    const it = arr[i]!
    if (it.kind === 'tool' && it.name === name && it.outputPreview === undefined) {
      arr[i] = { ...it, outputPreview: output, isError: isErr, completedAt: at } as StreamItem
      return arr
    }
  }
  return arr
}
export function decideApproval(items: StreamItem[], id: string, granted: boolean): StreamItem[] {
  // 有 id(approvalId 或信封 eventId) → 按 id; LAN 旧协议无 id → 决定最后一张未决定的卡(同 Windows 前端本地置 decided)
  let hit = false
  const out = items.map((it) => {
    if (it.kind === 'approval' && (it.id === id || (it.approvalId !== '' && it.approvalId === id)) && it.decided === null) {
      hit = true
      return { ...it, decided: granted } as StreamItem
    }
    return it
  })
  if (hit || id === '') return out
  for (let i = out.length - 1; i >= 0; i--) {
    const it = out[i]!
    if (it.kind === 'approval' && it.decided === null) {
      const cp = out.slice()
      cp[i] = { ...it, decided: granted } as StreamItem
      return cp
    }
  }
  return out
}

/** 状态归约:RunEvent → 新 ChatState(纯函数,不改入参) */
export function reduce(st: ChatState, ev: RunEvent): ChatState {
  // 去重
  if (st.seen.has(ev.eventId)) return st
  const seen = new Set(st.seen)
  seen.add(ev.eventId)
  const base: ChatState = { ...st, seen, lastEventSeq: Math.max(st.lastEventSeq, ev.seq) }

  switch (ev.kind) {
    case 'state':
      return base
    case 'run.started': {
      const task = payStr(ev.extra, 'task')
      const last = base.items[base.items.length - 1]
      const dup = last !== undefined && last.kind === 'user' && task !== '' && base.lastSentText !== '' && task.endsWith(base.lastSentText)
      const items = (ev.inView && !dup && task !== '') ? base.items.concat([mk('user', ev.eventId)]) : base.items
      if (ev.inView && !dup && task !== '') (items[items.length - 1] as { text?: string }).text = task
      return { ...base, running: true, queuePosition: 0, runId: runIdOf(ev.extra), items }
    }
    case 'queued':
      return { ...base, queuePosition: typeof ev.extra.position === 'number' ? ev.extra.position : base.queuePosition }
    case 'delta': {
      // Windows App.tsx L292: c.sessionId === activeRef.current 才拼接
      const streamBuf = ev.inView ? base.streamBuf + ev.text : base.streamBuf
      return { ...base, streaming: ev.inView, streamBuf }
    }
    case 'line': {
      const logs = base.logs.concat([{ sid: ev.sessionId !== '' ? ev.sessionId.slice(0, 10) : '', text: ev.text }])
      return { ...base, logs: logs.length > 200 ? logs.slice(logs.length - 200) : logs }
    }
    case 'run.completed': {
      const messages = base.messages.concat([{ role: 'assistant', text: ev.text !== '' ? ev.text : base.streamBuf, tools: [] }])
      const turns = payNum(ev.extra, 'turns'), toolUses = payNum(ev.extra, 'toolUses')
      const u = pay(ev.extra, 'usage')
      const tokens = (u !== undefined && u !== null && typeof u === 'object')
        ? (typeof u.totalTokens === 'number' ? u.totalTokens : (u.promptTokens ?? 0) + (u.completionTokens ?? 0)) : -1
      const a = mk('assistant', ev.eventId) as unknown as { kind: string; id: string; text: string }
      a.text = ev.text !== '' ? ev.text : base.streamBuf
      const sum = mk('turnsum', ev.eventId + '-sum') as unknown as { kind: string; id: string; turns: number; tools: number; tokens: number }
      sum.turns = turns; sum.tools = toolUses; sum.tokens = tokens
      // FIX-17 ②: inView 才归并 assistant + turnsum / messages; streamBuf 只在 inView 时清(他会话的 completed 不该清掉当前正在拼的字)
      const inV = ev.inView !== false
      return { ...base, running: false, streaming: false, streamBuf: inV ? '' : base.streamBuf, messages: inV ? messages : base.messages, lastFinalText: ev.text, items: inV ? base.items.concat([a as unknown as StreamItem, sum as unknown as StreamItem]) : base.items }
    }
    case 'run.failed': {
      const logs = base.logs.concat([{ sid: ev.sessionId !== '' ? ev.sessionId.slice(0, 10) : '', text: `⚠ ${ev.text}` }])
      const e = pay(ev.extra, 'error')
      const code = (e !== undefined && e !== null && typeof e === 'object' && typeof e.code === 'string' && e.code !== '') ? e.code : (typeof ev.extra.code === 'string' && ev.extra.code !== '' ? ev.extra.code : 'UNKNOWN')
      const msg = (e !== undefined && e !== null && typeof e === 'object' && typeof e.message === 'string' && e.message !== '') ? e.message : ev.text
      const er = mk('error', ev.eventId) as unknown as { kind: string; id: string; code: string; message: string; sessionId: string; runId: string }
      er.code = code; er.message = msg; er.sessionId = ev.sessionId; er.runId = runIdOf(ev.extra)
      const inVE = ev.inView !== false
      return { ...base, running: false, streaming: false, lastError: msg, logs: logs.length > 200 ? logs.slice(logs.length - 200) : logs, items: inVE ? base.items.concat([er as unknown as StreamItem]) : base.items }
    }
    case 'approval.required': {
      const ap = payStr(ev.extra, 'argsPreview')
      const toolName = payStr(ev.extra, 'tool') !== '' ? payStr(ev.extra, 'tool') : ev.name   // 信封键是 tool(ApprovalRequiredPayload)
      const c = mk('approval', ev.eventId) as unknown as { kind: string; id: string; approvalId: string; tool: string; argsPreview: string; risk: string; sessionId: string; decided: boolean | null }
      c.approvalId = payStr(ev.extra, 'approvalId'); c.tool = toolName; c.argsPreview = ap !== '' ? ap : JSON.stringify(ev.extra.args || {})
      c.risk = payStr(ev.extra, 'risk'); c.sessionId = ev.sessionId; c.decided = null
      // FIX-17 ②: Windows L222 只有 env.sessionId === active 时卡进 items; approval 对象(胶囊 / 通知)照旧
      const inVA = ev.inView !== false
      return { ...base, approval: { name: ev.name, args: ev.extra.args || {}, sessionId: ev.sessionId }, items: inVA ? base.items.concat([c as unknown as StreamItem]) : base.items }
    }
    case 'approval.done': {
      const aid = payStr(ev.extra, 'approvalId')
      const granted = pay(ev.extra, 'granted') === true || ev.extra.granted === true
      // FIX-17 ②: 他会话的 done 不动我的卡(decideApproval 无匹配会回退决定最后一张未决定的卡); approval 对象照旧清
      if (ev.inView === false) return { ...base, approval: null }
      return { ...base, approval: null, items: decideApproval(base.items, aid !== '' ? aid : ev.eventId, granted) }
    }
    case 'artifact.created': {
      const a = pay(ev.extra, 'artifact')
      if (a === undefined || a === null || typeof a !== 'object') return base
      const ar = mk('artifact', ev.eventId) as unknown as { kind: string; id: string; relPath: string; title: string }
      ar.relPath = String(a.relPath ?? ''); ar.title = String(a.title ?? a.relPath ?? '')
      return { ...base, items: ev.inView !== false ? base.items.concat([ar as unknown as StreamItem]) : base.items }
    }
    case 'tool.started': {
      const t = mk('tool', ev.eventId) as unknown as { kind: string; id: string; name: string; argsPreview: string; startedAt: string }
      t.name = ev.name; t.argsPreview = payStr(ev.extra, 'argsPreview'); t.startedAt = occurredAtOf(ev.extra)
      return { ...base, items: ev.inView !== false ? base.items.concat([t as unknown as StreamItem]) : base.items }
    }
    case 'tool.completed':
      // FIX-17 ②: Windows L200-212 inView 才回填
      if (ev.inView === false) return base
      return { ...base, items: completeTool(base.items, ev.name, payStr(ev.extra, 'outputPreview'), pay(ev.extra, 'isError') === true, occurredAtOf(ev.extra)) }
    case 'line':
    case 'ignored':
    default:
      return base
  }
}
