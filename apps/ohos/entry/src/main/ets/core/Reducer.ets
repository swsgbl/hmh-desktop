/**
 * 事件归约器(ArkTS 严苛模式版;tests/reducer-ets.ts 是本文件的原样拷贝,只改 import 路径 —— 行为测试跑的是那份拷贝)
 * 双协议:LAN 旧事件名 + hmh 信封。去重/sessionId 过滤/状态转移。
 */
import { RunEvent, RunEventKind, RawEvent, ChatState, ChatMessage, ApprovalCard, LogRow } from '../model/Types'
import { TurnItemsState, initialTurnItems, onTool, onToolResult, onFinal, onRunStart } from '../model/TurnItems'
import { StreamItem, previewOfArgs, nowIso, cloneStreamItem, FailureEntry } from '../model/StreamItems'
import { reduceWait, waitAction, isEchoOf, findEcho, appendItem, appendThinking, closeThinking, STOP_GRACE_MS } from '../model/RunFeedback'
import { appendFailure, classifyFailure, FailureIncoming } from '../model/Failures'

export function toRunEvent(raw: RawEvent, currentSession: string, seqFallback: number): RunEvent | null {
  const d = raw.data as Record<string, Object>
  const sidObj = d['sessionId']
  const sid = typeof sidObj === 'string' ? sidObj : ''
  const idStr = raw.id
  const seq = idStr !== '' && isNum(idStr) ? parseInt(idStr) : seqFallback

  let kind: RunEventKind = 'ignored'
  let name = ''
  let text = ''
  let eventId = ''

  if (raw.event === 'hmh') {
    const k = typeof d['kind'] === 'string' ? d['kind'] as string : ''
    if (!ENVELOPE_KIND.has(k)) {
      return null
    }
    kind = ENVELOPE_KIND.get(k) as RunEventKind
    eventId = typeof d['eventId'] === 'string' && (d['eventId'] as string) !== '' ? d['eventId'] as string : `hmh:${seq}`
    // v7 O3-10: hmh 信封 name/text 在 payload 内(tool.started{name} / run.completed{text}); 顶层兼容旧路径
    const p = d['payload']
    const po = (p !== undefined && p !== null && typeof p === 'object') ? p as Record<string, Object> : d
    const nm = po['name']
    const tx = po['text']
    name = typeof nm === 'string' ? nm as string : (typeof d['name'] === 'string' ? d['name'] as string : '')
    text = typeof tx === 'string' ? tx as string : (typeof d['text'] === 'string' ? d['text'] as string : (typeof d['chunk'] === 'string' ? d['chunk'] as string : ''))
  } else {
    switch (raw.event) {
      case 'hello':
      case 'state':
        kind = 'state'
        eventId = `state:${seq}`
        break
      case 'busy':
        kind = d['busy'] === true ? 'run.started' : 'ignored'
        eventId = `busy:${seq}`
        break
      case 'delta': {
        // FIX-5 D6 + LOC-F3b(Windows electron/main/stream-chunk.ts): kind = d.kind 或 d.k(先 kind 后 k), 都没有 = 'text';
        // 'line' → 日志面板行, 不进文本流; 'reasoning' → 思考增量(与正文分开存、分开渲染); 其它(如 reset)不进任何流
        const kObj = d['kind']
        const kOld = d['k']
        const k = typeof kObj === 'string' && (kObj as string) !== '' ? kObj as string : (typeof kOld === 'string' && (kOld as string) !== '' ? kOld as string : 'text')
        kind = k === 'line' ? 'line' : (k === 'reasoning' ? 'thinking' : (k === 'text' ? 'delta' : 'ignored'))
        eventId = `${kind}:${seq}`
        text = typeof d['chunk'] === 'string' ? d['chunk'] as string : ''
        break
      }
      case 'line':
        kind = 'line'
        eventId = `line:${seq}`
        text = typeof d['text'] === 'string' ? d['text'] as string : ''
        break
      case 'tool':
        kind = 'tool.started'
        eventId = `tool:${seq}`
        name = typeof d['name'] === 'string' ? d['name'] as string : ''
        break
      case 'toolResult':
        kind = 'tool.completed'
        eventId = `toolResult:${seq}`
        name = typeof d['name'] === 'string' ? d['name'] as string : ''
        text = typeof d['preview'] === 'string' ? d['preview'] as string : ''
        break
      case 'approvalReq':
        kind = 'approval.required'
        eventId = `approvalReq:${seq}`
        name = typeof d['name'] === 'string' ? d['name'] as string : ''
        break
      case 'approvalDone':
        kind = 'approval.done'
        eventId = `approvalDone:${seq}`
        name = typeof d['name'] === 'string' ? d['name'] as string : ''
        break
      case 'final':
        kind = 'run.completed'
        eventId = `final:${seq}`
        text = typeof d['text'] === 'string' ? d['text'] as string : ''
        break
      case 'error':
        kind = 'run.failed'
        eventId = `error:${seq}`
        text = typeof d['message'] === 'string' ? d['message'] as string : ''
        break
      case 'queued':
        kind = 'queued'
        eventId = `queued:${seq}`
        break
      default:
        return null
    }
  }

  if (kind !== 'state' && sid !== '' && currentSession !== '' && sid !== currentSession) {
    return null
  }
  // FIX-17 ②(Windows App.tsx L178 inView = env.sessionId === activeRef.current): 没打开会话(新建会话, currentSession='')
  // 时别的会话的事件不再归并进 items / streamBuf / turnItems / messages; running / lastError / lastFinalText / logs 等全局量不受影响。
  // 无 sid 的旧协议事件照旧放行。
  const inView = sid === '' || sid === currentSession
  const ev: RunEvent = {
    eventId: eventId,
    seq: seq,
    kind: kind,
    sessionId: sid,
    name: name,
    text: text,
    extra: raw.data,
    inView: inView
  }
  return ev
}

const ENVELOPE_KIND: Map<string, string> = new Map([
  ['run.started', 'run.started'],
  ['run.completed', 'run.completed'],
  ['run.failed', 'run.failed'],
  ['delta', 'delta'],
  ['line', 'line'],
  ['tool.started', 'tool.started'],
  ['tool.completed', 'tool.completed'],
  ['approval.required', 'approval.required'],
  ['approval.done', 'approval.done'],
  ['artifact.created', 'artifact.created'],
  ['queued', 'queued'],
  ['state', 'state']
])

/** v7 O3-10: hmh 信封 payload 是嵌套对象(contracts/event.ts); 旧 LAN 协议字段在顶层 → 两种都取, payload 优先 */
function pay(extra: Record<string, Object>, key: string): Object | undefined {
  const p = extra['payload']
  if (p !== undefined && p !== null && typeof p === 'object') {
    const po = p as Record<string, Object>
    const v = po[key]
    if (v !== undefined) {
      return v
    }
  }
  return extra[key]
}

function payStr(extra: Record<string, Object>, key: string): string {
  const v = pay(extra, key)
  return typeof v === 'string' ? v as string : ''
}

function payNum(extra: Record<string, Object>, key: string): number {
  const v = pay(extra, key)
  return typeof v === 'number' ? v as number : 0
}

/**
 * 旧事件名的 error 帧没有错误码时, 按内核给 hmh 信封定码的同一条规则(hmharness packages/web/src/server.ts 的 run.failed):
 * provider 认证 / 余额 → AUTH_FAILED, 其它 → RUNTIME_CRASHED —— 与 Windows「查看详情」里看到的一致。
 */
function legacyFailureCode(message: string): string {
  return /provider:[\s\S]*HTTP 40[123]\b/.test(message) ? 'AUTH_FAILED' : 'RUNTIME_CRASHED'
}

/** 信封顶层 runId(RunEvent.extra = 整个 data) */
function runIdOf(extra: Record<string, Object>): string {
  const r = extra['runId']
  return typeof r === 'string' ? r as string : ''
}

function occurredAtOf(extra: Record<string, Object>): string {
  const t = extra['occurredAt']
  return typeof t === 'string' && (t as string) !== '' ? t as string : nowIso()
}

function mkItem(kind: string, id: string): StreamItem {
  const it = new StreamItem()
  // ArkTS 严苛: 不用 string as 联合类型
  if (kind === 'tool') {
    it.kind = 'tool'
  } else if (kind === 'user') {
    it.kind = 'user'
  } else if (kind === 'assistant') {
    it.kind = 'assistant'
  } else if (kind === 'turnsum') {
    it.kind = 'turnsum'
  } else if (kind === 'error') {
    it.kind = 'error'
  } else if (kind === 'artifact') {
    it.kind = 'artifact'
  } else if (kind === 'approval') {
    it.kind = 'approval'
  }
  it.id = id
  return it
}

/** tool.completed: 从尾向前找同名且未完成的工具, 回填 outputPreview/isError/completedAt(Windows App.tsx L212-222) */
function completeTool(items: StreamItem[], name: string, output: string, isErr: boolean, at: string): StreamItem[] {
  const arr = items.slice()
  for (let i = arr.length - 1; i >= 0; i--) {
    const it = arr[i]
    if (it.kind === 'tool' && it.name === name && it.outputPreview === null) {
      const n = cloneStreamItem(it)
      n.outputPreview = output
      n.isError = isErr
      n.completedAt = at
      arr[i] = n
      return arr
    }
  }
  return arr
}

/** 审批决定: 同 approvalId(或同 id)的卡置 decided(Windows ChatStream decided Record);
 *  无匹配(LAN 旧协议 required/done 的 eventId 不同且无 approvalId) → 决定最后一张未决定的卡 */
function decideApproval(items: StreamItem[], id: string, granted: boolean): StreamItem[] {
  let hit = false
  const arr = items.slice()
  for (let i = 0; i < arr.length; i++) {
    const it = arr[i]
    if (it.kind === 'approval' && (it.id === id || (it.approvalId !== '' && it.approvalId === id)) && it.decided === null) {
      const n = cloneStreamItem(it)
      n.decided = granted
      arr[i] = n
      hit = true
    }
  }
  if (hit) {
    return arr
  }
  for (let i = arr.length - 1; i >= 0; i--) {
    const it = arr[i]
    if (it.kind === 'approval' && it.decided === null) {
      const n = cloneStreamItem(it)
      n.decided = granted
      arr[i] = n
      return arr
    }
  }
  return arr
}

function isNum(s: string): boolean {
  if (s === '') {
    return false
  }
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c < 48 || c > 57) {
      return false
    }
  }
  return true
}

/** FIX-5 D6: 行 = { sid: 会话 id 前 10 位, text }(Windows log-sid + log-text), 最近 200 条 */
function appendLog(logs: LogRow[], sid: string, text: string): LogRow[] {
  const arr = logs.slice()
  const row: LogRow = { sid: sid !== '' ? sid.slice(0, 10) : '', text: text } as LogRow
  arr.push(row)
  return arr.length > 200 ? arr.slice(arr.length - 200) : arr
}

/** 状态归约:返回新状态(浅拷贝+数组重建,驱动 ArkUI @State 刷新) */
export function reduce(st: ChatState, ev: RunEvent, now: number = Date.now()): ChatState {
  if (st.seenEventIds.has(ev.eventId)) {
    return st
  }
  const seen = new Set<string>(st.seenEventIds)
  seen.add(ev.eventId)
  const next: ChatState = {
    sessionId: st.sessionId,
    running: st.running,
    queuePosition: st.queuePosition,
    messages: st.messages,
    streaming: st.streaming,
    streamBuf: st.streamBuf,
    approval: st.approval,
    lastFinalText: st.lastFinalText,
    lastError: st.lastError,
    lastEventSeq: Math.max(st.lastEventSeq, ev.seq),
    seenEventIds: seen,
    turnItems: st.turnItems,
    logs: st.logs,
    items: st.items,
    runId: st.runId,
    lastSentText: st.lastSentText,
    wait: st.wait,
    queuedId: st.queuedId,
    stopSessionId: st.stopSessionId,
    stoppedAt: st.stoppedAt
  }

  const extra = ev.extra as Record<string, Object>
  switch (ev.kind) {
    case 'tool.started': {
      // v7 O3-10: 参数预览优先取信封 payload.argsPreview(Windows ToolStartedPayload), 旧 LAN 路径取 args 对象
      const ap = payStr(extra, 'argsPreview')
      const argsRaw: Object | undefined = extra['args']
      const preview = ap !== '' ? ap : previewOfArgs(argsRaw !== undefined ? argsRaw : null)
      if (ev.inView) {
        const it = mkItem('tool', ev.eventId)
        it.name = ev.name
        it.argsPreview = preview
        it.startedAt = occurredAtOf(extra)
        next.wait = null   // LOC-F3b(Windows contentArrived): 工具活动也算第一段内容, 占位撤下
        next.items = appendItem(next.items, it, now)   // 先收尾末尾还在进行的思考块
        next.turnItems = onTool(next.turnItems, ev.name, argsRaw !== undefined ? argsRaw : null)
      }
      break
    }
    case 'tool.completed': {
      const isErr = pay(extra, 'isError') === true || extra['isError'] === true
      const op = payStr(extra, 'outputPreview')
      const pvOld = typeof extra['preview'] === 'string' ? extra['preview'] as string : ''
      const pv = op !== '' ? op : pvOld
      // FIX-17 ②: Windows L200-212 inView 才回填
      if (ev.inView) {
        next.items = completeTool(next.items, ev.name, pv, isErr, occurredAtOf(extra))
        next.turnItems = onToolResult(next.turnItems, ev.name, isErr, pv)
      }
      break
    }
    case 'run.started': {
      next.running = true
      next.queuePosition = 0
      // FIX-17 ②: 他会话的 run.started 不清当前正在拼的 streamBuf
      if (ev.inView) {
        next.streamBuf = ''
        next.turnItems = onRunStart(next.turnItems)
      }
      next.runId = runIdOf(extra)
      // LOC-F3b(Windows App.tsx L246-256 + run-feedback.ts findEcho / reduceWait): 用户消息只上屏一次 ——
      // run.started 回流时按「最近一条本窗口发的消息(sent)与 task 对得上」去重(旧写法只比最后一条条目);
      // 别的入口(手机 / TUI / 网页版)在同一会话里发的, 回显时才上屏, 并同样给等待反馈
      const task = payStr(extra, 'task')
      if (ev.inView) {
        next.wait = reduceWait(next.wait, waitAction('started', task, now))
        if (task !== '' && findEcho(next.items, task) === null) {
          const u = mkItem('user', ev.eventId)
          u.text = task
          next.items = appendItem(next.items, u, now)
        }
        if (isEchoOf(task, next.lastSentText)) {
          next.queuedId = ''   // 排队的那条真正开始了(Windows L255: 按最近一次发送的原文判, 不看那条用户消息还在不在条目里)
        }
      }
      break
    }
    case 'queued':
      if (typeof extra['position'] === 'number') {
        next.queuePosition = extra['position'] as number
      }
      break
    case 'delta':
      // FIX-17 ②: Windows App.tsx L292 c.sessionId === activeRef.current 才拼接
      if (ev.inView && ev.text !== '') {
        next.streaming = true
        next.streamBuf = (next.streamBuf + ev.text).slice(-40000)   // Windows L370: 只留最近 40000 字符
        next.wait = null   // 正文开始: 占位撤下, 末尾还在进行的思考块到此结束
        next.items = closeThinking(next.items, now)
      }
      break
    case 'thinking':
      // LOC-F3b(Windows App.tsx L373-375): reasoning 增量进独立的思考块, 与正文分开存、分开渲染
      if (ev.inView && ev.text !== '') {
        next.wait = null
        next.items = appendThinking(next.items, ev.text, now)
      }
      break
    case 'run.completed': {
      const text = ev.text !== '' ? ev.text : next.streamBuf
      next.running = false
      next.streaming = false
      next.lastFinalText = ev.text
      if (ev.inView) {
        next.wait = reduceWait(next.wait, waitAction('ended'))   // LOC-F3b(Windows runEnded): 占位撤下; 排队中的任务保持不动(兜底定时器由 AppStore 设)
      }
      // FIX-17 ②: inView 才归并 assistant + turnsum / messages / turnItems; streamBuf 只在 inView 时清
      if (ev.inView) {
        const msgs: ChatMessage[] = next.messages.slice()
        msgs.push({ role: 'assistant', text: text, tools: [] } as ChatMessage)
        next.messages = msgs
        next.streamBuf = ''
      }
      // final 附带 turns/toolUses/usage → turnSum + 交付物卡
      const turns = payNum(extra, 'turns')
      const toolUses = payNum(extra, 'toolUses')
      const usageRaw: Object | undefined = pay(extra, 'usage') !== undefined ? pay(extra, 'usage') : extra['usage']
      let tokens = -1
      if (usageRaw !== undefined && typeof usageRaw === 'object') {
        const u = usageRaw as Record<string, Object>
        if (typeof u['totalTokens'] === 'number') {
          tokens = u['totalTokens'] as number
        } else if (typeof u['promptTokens'] === 'number' || typeof u['completionTokens'] === 'number') {
          // Windows App.tsx L254: promptTokens + completionTokens
          const pt = typeof u['promptTokens'] === 'number' ? u['promptTokens'] as number : 0
          const ct = typeof u['completionTokens'] === 'number' ? u['completionTokens'] as number : 0
          tokens = pt + ct
        }
      }
      // v7 O3-10: assistant + turnsum 两条(Windows L256-260)
      if (ev.inView) {
        next.turnItems = onFinal(next.turnItems, turns, toolUses, tokens)
        const a = mkItem('assistant', ev.eventId)
        a.text = text
        const s = mkItem('turnsum', ev.eventId + '-sum')
        s.turns = turns
        s.tools = toolUses
        s.tokens = tokens
        next.items = appendItem(appendItem(next.items, a, now), s, now)
      }
      break
    }
    case 'run.failed': {
      next.running = false
      next.streaming = false
      next.lastError = ev.text
      next.logs = appendLog(next.logs, ev.sessionId, `⚠ ${ev.text}`)
      if (ev.inView) {
        next.wait = reduceWait(next.wait, waitAction('ended'))   // LOC-F3b(Windows runEnded): 占位撤下(排队中的保持)
      }
      // v7 O3-10 E8: system turn = status-chip(code) + message + mono「会话 x · 运行 y」(Windows L266-276)
      const errObj = pay(extra, 'error')
      let code = 'UNKNOWN'
      let msg = ev.text
      if (errObj !== undefined && errObj !== null && typeof errObj === 'object') {
        const eo = errObj as Record<string, Object>
        if (typeof eo['code'] === 'string' && (eo['code'] as string) !== '') {
          code = eo['code'] as string
        }
        if (typeof eo['message'] === 'string' && (eo['message'] as string) !== '') {
          msg = eo['message'] as string
        }
      } else {
        const ec = extra['code']
        if (typeof ec === 'string' && (ec as string) !== '') {
          code = ec as string
        } else if (typeof extra['kind'] !== 'string') {
          // 旧事件名的 error 帧(hmh web 不在 desktop 模式时没有 hmh 信封)不带错误码 → legacyFailureCode;
          // hmh 信封缺码时照旧是 UNKNOWN(Windows App.tsx L322)
          code = legacyFailureCode(msg)
        }
      }
      next.lastError = msg
      // LOC-F3b(Windows App.tsx L328-335, failures.ts appendFailure): 用户刚点过停止 → 内核怎么措辞不可知, 以界面的动作为准 →「已停止」;
      // 同一运行里接连到来的失败合成一张卡(内核子进程的内部警告只留在「查看详情」里)
      const stopped = next.stopSessionId !== '' && next.stopSessionId === ev.sessionId && now - next.stoppedAt <= STOP_GRACE_MS
        && classifyFailure(msg, code) !== 'stopped'
      const incoming = new FailureIncoming()
      incoming.id = ev.eventId
      incoming.sessionId = ev.sessionId
      // 运行 id:帧自己带的优先;旧事件名的 error 帧不带(hmh web 不在 desktop 模式时没有 hmh 信封;2026-12-12 运行时取证抓到的真实帧),
      // 沿用这一轮开头 busy 帧给的(ChatState.runId)—— 溯源行「会话 x · 运行 y」不再缺后半句
      incoming.runId = runIdOf(extra) !== '' ? runIdOf(extra) : next.runId
      incoming.failures = [new FailureEntry(code, msg)]
      incoming.stopped = stopped
      // FIX-17 ②: Windows L268 inView 才进 items
      if (ev.inView) {
        next.items = appendFailure(next.items, incoming, now)
      }
      break
    }
    case 'line':
      // FIX-5 D6: Windows main/index.ts L585-590 — event 'line' 帧(text) 与 'delta' 帧 k==='line'(chunk) 都进日志面板
      next.logs = appendLog(next.logs, ev.sessionId, ev.text)
      break
    case 'approval.required': {
      const argsRaw: Object | undefined = extra['args']
      const emptyArgs: Record<string, Object> = {}
      const argsObj: Object = argsRaw !== undefined ? argsRaw : emptyArgs
      const ac: ApprovalCard = {
        name: ev.name,
        args: argsObj as object,
        sessionId: ev.sessionId,
        arrivedAt: Date.now()
      }
      next.approval = ac
      // v7 O3-10 E5: 审批卡进 items(Windows L224-236); argsPreview 优先信封; 信封键是 tool(ApprovalRequiredPayload)
      const ap = payStr(extra, 'argsPreview')
      const toolName = payStr(extra, 'tool') !== '' ? payStr(extra, 'tool') : ev.name
      const c = mkItem('approval', ev.eventId)
      c.approvalId = payStr(extra, 'approvalId')
      c.name = toolName
      c.argsPreview = ap !== '' ? ap : previewOfArgs(argsObj)
      c.risk = payStr(extra, 'risk')
      c.sessionId = ev.sessionId
      c.decided = null
      // FIX-17 ②: Windows L222 只有 env.sessionId === active 时卡进 items; approval 对象(胶囊 / 通知)照旧
      if (ev.inView) {
        next.wait = null   // LOC-F3b: 审批也算第一段内容, 占位撤下
        next.items = appendItem(next.items, c, now)
      }
      break
    }
    case 'approval.done': {
      // v7 O3-10: 已决定 → 结果行(不再直接清卡); approvalId 优先, 无则用 eventId
      const grantedRaw = pay(extra, 'granted')
      const grantedOld = extra['granted']
      const granted = grantedRaw === true || grantedOld === true
      const aid = payStr(extra, 'approvalId')
      // FIX-17 ②: 他会话的 done 不动我的卡(decideApproval 无匹配会回退决定最后一张未决定的卡); approval 对象照旧清
      if (ev.inView) {
        next.items = decideApproval(next.items, aid !== '' ? aid : ev.eventId, granted)
      }
      next.approval = null
      break
    }
    case 'artifact.created': {
      // v7 O3-10 E6: 交付物行(Windows L245-249)
      const aObj = pay(extra, 'artifact')
      if (aObj !== undefined && aObj !== null && typeof aObj === 'object') {
        const ao = aObj as Record<string, Object>
        const rp = typeof ao['relPath'] === 'string' ? ao['relPath'] as string : ''
        const tt = typeof ao['title'] === 'string' ? ao['title'] as string : rp
        const ar = mkItem('artifact', ev.eventId)
        ar.relPath = rp
        ar.title = tt
        if (ev.inView) {
          next.wait = null   // LOC-F3b: 交付物也算第一段内容, 占位撤下
          next.items = appendItem(next.items, ar, now)
        }
      }
      break
    }
    default:
      break
  }
  return next
}
