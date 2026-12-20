/**
 * HMH Desktop 鸿蒙版 · 全部 DTO 与领域类型
 * 契约来源:G:\hmharness\packages\web\src\server.ts (LAN 7788)
 * 注意:ArkTS 严苛模式——只用接口/类,不用 any,不用字面量推类型
 */
import { TurnItemsState, initialTurnItems } from './turn-items-ets.ts'
import { StreamItem } from './stream-items-ets.ts'
import { WaitState } from './run-feedback.ts'

// ---------- /api/state ----------
export interface WorkspaceInfo {
  id: string
  name: string
  path: string
}

export interface StateObj {
  model: string
  chatProvider: string
  home: string
  locale: string
  busy: boolean
  busySessions: string[]
  approvalPending: boolean
  queue: number
  activeSessionId: string
  activeThreadCwd: string
  exposure: string
  workspace: WorkspaceInfo | null
  daemonVersion: string
  providers?: object[]
  providersDetail?: object[]   // O3-8: 带 keyTail/hasKey 的 provider 明细(模型服务页)
  settings?: object
  approval?: string   // FIX-3 B10: settings.approval('ask'|'auto'), Windows App.tsx L391
}

// ---------- /api/sessions ----------
export interface SessionInfo {
  id: string
  title: string
  task: string
  outcome: string
  turns: number
  toolUses: number
  time: string
  cwd: string
  branch: string
  createdAt: string
  updatedAt: string
}

export interface SessionsResp {
  sessions: SessionInfo[]
  nextCursor: string
  workspace: string
}

export interface SessionMessage {
  role: string
  text: string
  tools: string[]
}

export interface SessionDetail {
  id: string
  model: string
  cwd: string
  messages: SessionMessage[]
}

// ---------- /api/workspaces ----------
export interface WorkspacesResp {
  current: string
  items: WorkspaceInfo[]
}

// ---------- /api/fs ----------
export interface FsSegment {
  name: string
  path: string
}

export interface FsEntry {
  name: string
  path: string
}

export interface FsDirResp {
  path: string
  segments: FsSegment[]
  parent: string
  dirs: FsEntry[]
  files?: FsEntry[]
}

export interface FsReadResp {
  path: string
  rel: string
  size: number
  text?: string
  binary: boolean
  truncated?: boolean
}

// ---------- 任务提交 ----------
export type TaskMode = 'ask' | 'auto' | 'yolo'

export interface TaskReq {
  text: string
  sessionId?: string
  mode: TaskMode
  attachments?: string[]   // 工作区相对路径(@文件引用),服务端 references-first
  images?: string[]        // base64 图片(≤3 张,相册附件)
}

export interface TaskResp {
  ok: boolean
  sessionId?: string
  queued?: boolean
  position?: number
}

// ---------- 审批 ----------
export interface ApproveReq {
  granted: boolean
  sessionId: string
}

// ---------- SSE 事件(LAN 旧事件名) ----------
export interface RawEvent {
  id: string           // SSE id 行(seq,无则空串)
  event: string        // 事件名:hello/busy/tool/toolResult/line/delta/...
  data: object         // 原始 data JSON
}

// ---------- 归约后统一领域事件(双协议归一) ----------
export type RunEventKind =
  | 'state'          // 全量状态
  | 'run.started'    // busy{busy:true} 或 hmh 信封 run.started
  | 'run.completed'  // final 或信封
  | 'run.failed'     // error 或信封
  | 'delta'          // 流式增量
  | 'thinking'       // LOC-F3b(Windows WFB1): 思考增量(delta 帧 kind / k = reasoning), 与正文分开存、分开渲染
  | 'line'           // 终端行
  | 'tool.started'   // tool 或信封
  | 'tool.completed' // toolResult 或信封
  | 'approval.required'
  | 'approval.done'
  | 'artifact.created'  // v7 O3-10: 交付物(Windows App.tsx L245)
  | 'queued'
  | 'ignored'

export interface RunEvent {
  eventId: string       // 去重键:显式 id > kind:seq 自造
  seq: number           // SSE id 序号(无则递增占位)
  kind: RunEventKind
  sessionId: string     // 无则空串(全局)
  name: string          // 工具名/审批名,无则空
  text: string          // delta chunk / final text / line text / error message
  extra: object         // 原始 data 透传(按需取字段)
  inView: boolean        // FIX-17 ②: 事件会话 === 当前会话(或无 sid); false → 不归并进 items(Windows App.tsx L178)
}

// ---------- 聊天 UI 状态(归约产物) ----------
export interface ChatMessage {
  role: string       // 'user' | 'assistant' | 'system'
  text: string
  tools: string[]
}

export interface ApprovalCard {
  name: string
  args: object
  sessionId: string
  arrivedAt: number
}

export interface ChatState {
  sessionId: string
  running: boolean
  queuePosition: number
  messages: ChatMessage[]
  streaming: boolean
  streamBuf: string
  approval: ApprovalCard | null
  lastFinalText: string
  lastError: string
  lastEventSeq: number     // 已见最大 SSE seq(重连 Last-Event-ID)
  seenEventIds: Set<string>
  turnItems: TurnItemsState  // v2: 工具卡/交付物卡/回合汇总
  logs: LogRow[]             // v2: runtime line 流(最近 200); FIX-5: 行 = 会话 id 前 10 位 + 文本(Windows LogsPane L263-264)
  items: StreamItem[]        // v7 O3-10: Windows stream/types.ts 七类 Item 单一交错列表(回放 40 条 + 实时追加)
  runId: string              // v7 O3-10: 当前 run.id(run.failed 错误卡 meta「会话 x · 运行 y」)
  lastSentText: string       // v7 O3-10: 本地刚发送的原文(run.started 回流去重, Windows App.tsx L196-206)
  wait: WaitState | null    // LOC-F3b(Windows WFB1): 发出之后、第一段内容之前的等待(助手占位 + 状态文字);null = 不显示
  queuedId: string          // LOC-F3b: 内核排队中的那条用户消息(气泡下方标「排队中」);'' = 没有
  stopSessionId: string     // LOC-F3b: 用户最近一次点停止的会话;'' = 没点过
  stoppedAt: number         // LOC-F3b: 用户最近一次点停止的时刻(毫秒);其后 STOP_GRACE_MS 内这个会话的失败按「已停止」说
}

/** FIX-5 D6: Windows log-row = <span log-sid>{sessionId.slice(0,10)}</span> + <span log-text>{text}</span> */
export interface LogRow {
  sid: string     // 会话 id 前 10 位(空会话 → '')
  text: string
}

// ---------- 简单请求体 ----------
export interface SimpleSidReq {
  sessionId: string
}

export interface RenameReq {
  title: string
}

export interface WsUseReq {
  id: string
}

export interface LocaleReq {
  locale: string
}

export interface ModelReq {
  name: string
}

// #13 审批模式 POST /api/config
export interface ApprovalReq {
  approval: string   // 'ask' | 'auto'
}

// #14 Provider POST /api/providers (apiKey 省略=保留原值,不回传密钥)
export interface ProviderUpsertReq {
  name: string
  baseUrl: string
  model: string
  apiKey?: string
}

export interface ProviderRow {
  name: string
  model: string
  purposes: string[]
  hasKey?: boolean       // O3-8: 密钥是否已配(模型服务页「密钥 ····末四」/「未配置密钥」)
  keyTail?: string       // O3-8: 密钥末 4 位(providersDetail.keyTail; 无 hasKey 时为空串)
}

// #11 @文件引用 GET /api/fs/search 响应
export interface FsSearchHit {
  rel: string
  path: string
  kind: string
}

export interface FsSearchResp {
  results: FsSearchHit[]
  total: number
  truncated: boolean
}

// ---------- v7 O3-5 检查器: 变更 / 远程(Windows App.tsx loadDiff / remoteWebStatus) ----------

/** /api/diff 条目(Windows {state, path}; state 空串 = 未跟踪的默认 M 由 UI 补) */
export interface DiffEntry {
  state: string
  path: string
}

/** /api/diff 响应(routes/sessions.ts L82): git=false 时 changed 空 */
export interface DiffResp {
  git: boolean
  cwd: string
  changed: DiffEntry[]
  stat: string
}

/** /api/remote-info 响应(routes/remote.ts L70) */
export interface RemoteInfo {
  lanIp: string
  port: number
  exposure: string
  token: string
}

export function newChatState(sessionId: string): ChatState {
  return {
    sessionId: sessionId,
    running: false,
    queuePosition: 0,
    messages: [],
    streaming: false,
    streamBuf: '',
    approval: null,
    lastFinalText: '',
    lastError: '',
    lastEventSeq: 0,
    seenEventIds: new Set<string>(),
    turnItems: initialTurnItems(),
    logs: [] as LogRow[],
    items: [] as StreamItem[],
    runId: '',
    lastSentText: '',
    wait: null,
    queuedId: '',
    stopSessionId: '',
    stoppedAt: -1
  } as ChatState
}
