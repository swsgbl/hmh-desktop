/**
 * FIX-14 演示模式客户端假运行时(ArkTS 同构 = apps/ohos/demo-runtime.ts, 单测在那里)。
 *
 * 基准 = Windows fake host(wtA7 apps/desktop/resources/fake-host.cjs): Windows 演示模式(mode 'fake')由本地假宿主用
 * 与真实内核同一套 /api 形状应答; 深开鸿没有本地宿主 → 由本模块在接口层(store.api())应答, 真实模式代码路径零改动。
 * 逐字照抄的事实与「与 Windows 的差异」见 demo-runtime.ts 头注释(示例会话 3 条为深开鸿补充; 中断补发 run.completed)。
 *
 * 用法(AppStore): api() 在演示模式返回 DemoRuntime 的 getJson/postJson/getText(与 ApiClient 同签名);
 * 演示链的每个事件经 emit 回调交给 handleFrame(与内核 SSE 推送完全相同的路径)。
 */
import { ApiError } from '../net/ApiClient'

export const DEMO_DELAY_MS: number = 30

export interface DemoSession {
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

function mkSession(id: string, title: string, toolUses: number, time: string): DemoSession {
  return {
    id: id,
    title: title,
    task: '',
    outcome: 'ok',
    turns: 1,
    toolUses: toolUses,
    time: time,
    cwd: 'C:\\demo',
    branch: '',
    createdAt: time,
    updatedAt: time
  } as DemoSession
}

/** FIX-22 B2: Windows seedStream 原文(parity.ts L17 MD.zh / L30 task), 导出 main 之前的流区内容 */
export const DEMO_SEED_TASK: string = '给代码块加一个拷贝按钮'
export const DEMO_SEED_MD: string = ['改动已完成,小结如下:', '', '## 说明', '', '- 新增 \u0060parseBlocks\u0060 解析器', '- 代码块带拷贝按钮', '', '\u0060\u0060\u0060ts', 'export const answer = 42;', '\u0060\u0060\u0060'].join('\n')

interface SeedArgs {
  path: string
}

/** FIX-22 B2: 种子会话打开时回放的事件帧(= parity.ts L31-34 fakeEmit 同序同载荷, sessionId 指向 demo-out;
 *  occurredAt 固定相差 1ms → 工具卡「read_file 1ms」与 Windows 导出同名; eventId 固定保证截图稳定) */
export function demoSeedFrames(sessionId: string): DemoEnvelope[] {
  const at0 = '2026-12-04T00:18:00.000Z'
  const at1 = '2026-12-04T00:18:00.001Z'
  const runId = 'demo-seed'
  const p1 = new DemoPay()
  p1.task = DEMO_SEED_TASK
  p1.mode = 'auto'
  const p2 = new DemoPay()
  p2.name = 'read_file'
  const arg: SeedArgs = { path: 'README.md' }
  p2.argsPreview = JSON.stringify(arg)
  const p3 = new DemoPay()
  p3.name = 'read_file'
  p3.isError = false
  p3.outputPreview = '# demo workspace'
  const p4 = new DemoPay()
  p4.text = DEMO_SEED_MD
  p4.turns = 1
  p4.toolUses = 1
  const out: DemoEnvelope[] = []
  const kinds: string[] = ['run.started', 'tool.started', 'tool.completed', 'run.completed']
  const ats: string[] = [at0, at0, at1, at1]
  const pays: DemoPay[] = [p1, p2, p3, p4]
  for (let i = 0; i < 4; i++) {
    const env = new DemoEnvelope()
    env.eventId = 'demo-seed-' + (i + 1).toString()
    env.sessionId = sessionId
    env.runId = runId
    env.seq = i + 1
    env.occurredAt = ats[i]
    env.kind = kinds[i]
    env.payload = pays[i]
    out.push(env)
  }
  return out
}

/** 示例会话(深开鸿补充; 固定时间保证截图稳定) */
export const DEMO_SESSIONS: DemoSession[] = [
  mkSession('demo-hello', '演示: 读取 README', 1, '2026-12-04T10:20:00.000Z'),
  mkSession('demo-out', '新会话', 1, '2026-12-04T00:18:00.000Z'),
  mkSession('demo-notes', '演示: 整理笔记', 2, '2026-12-03T16:45:00.000Z')
]

interface DemoMessage {
  role: string
  text: string
  tools: string[]
}

function msg(role: string, text: string, tools: string[]): DemoMessage {
  return { role: role, text: text, tools: tools } as DemoMessage
}

/** 示例会话点开后的消息(第一条 = Windows 假宿主详情 L421-424 原文逐字) */
export function demoMessages(id: string): DemoMessage[] {
  if (id === 'demo-out') {
    // FIX-22 B2: 种子会话 = Windows parity.ts seedStream 同一轮任务; 打开时由 replaySeed 回放 4 帧, 这里的 messages 不再被读到
    return [msg('user', DEMO_SEED_TASK, []), msg('assistant', DEMO_SEED_MD, ['read_file'])]
  }
  if (id === 'demo-notes') {
    return [msg('user', '把 docs/notes.md 里的 demo 要点整理一下', []), msg('assistant', '已整理 demo 要点并追加到 docs/notes.md(fake 预览)。', ['read_file', 'write_file'])]
  }
  return [msg('user', '之前的任务(fake 预览)', []), msg('assistant', '这是历史会话的回复预览(fake)。', ['read_file'])]
}

interface DemoProvider {
  name: string
  model: string
  baseUrl: string
  hasKey: boolean
  keyTail: string
  purposes: string[]
}

/** state.settings */
export interface SettingsResp { approval: string }
/** state.workspace / workspaces.items[] */
export interface WsItem { id: string; name: string; path: string }
/** GET /api/state */
export interface StateResp {
  daemonVersion: string; desktop: boolean; model: string; chatProvider: string; locale: string;
  busySessions: string[]; approvalPending: boolean; queue: string[];
  settings: SettingsResp; workspace: WsItem; providers: DemoProvider[]; providersDetail: DemoProvider[]
}
/** GET /api/workspaces */
export interface WorkspacesResp { current: string; items: WsItem[] }
/** fs dirs[] / files[] 条目 */
export interface FsEntry { name: string; path: string; rel?: string; size?: number; dir?: boolean }
/** GET /api/fs 非空路径 */
export interface FsResp { path: string; segments: FsEntry[]; parent: string; dirs: FsEntry[]; files: FsEntry[] }
/** GET /api/fs/read */
export interface FsReadResp { path: string; rel: string; size: number; text: string }
/** GET /api/fs/search */
export interface FsSearchResp { results: FsHit[]; truncated: boolean; total: number }
/** fs/search 命中条目 */
export interface FsHit { rel: string; path: string; kind: string }
/** diff.changed[] */
export interface DiffItem { state: string; path: string }
/** GET /api/diff */
export interface DiffResp { git: boolean; cwd: string; changed: DiffItem[]; stat: string }
/** GET /api/cognitive */
export interface CognitiveResp {
  memory: CognitiveMemory; trajectories: number; auditEvents: number; worldModel: CognitiveWorld; calibration: CognitiveCalib
}
export interface CognitiveMemory { layers: number; entries: number; contradictions: number }
export interface CognitiveWorld { version: number; beliefs: number; trusted: number; brier: number }
export interface CognitiveCalib { predictions: number; reliability: number }

const DEMO_PROVIDERS: DemoProvider[] = [
  { name: 'demo', model: 'fake-m', baseUrl: 'http://127.0.0.1:9/v1', hasKey: true, keyTail: '1234', purposes: ['chat'] } as DemoProvider,
  { name: 'demo-vision', model: 'fake-m-vision', baseUrl: 'http://127.0.0.1:9/v1', hasKey: true, keyTail: '5678', purposes: ['chat'] } as DemoProvider
]

export function providerModel(name: string): string {
  for (const p of DEMO_PROVIDERS) {
    if (p.name === name) {
      return p.model
    }
  }
  return 'fake-model'
}

function providersDetail(): DemoProvider[] {
  const out: DemoProvider[] = []
  for (const p of DEMO_PROVIDERS) {
    out.push({ name: p.name, model: p.model, baseUrl: p.baseUrl, hasKey: p.hasKey, keyTail: p.keyTail, purposes: p.purposes } as DemoProvider)
  }
  return out
}

/** GET /api/state(fake-host.cjs L206-227; 另带 guardState 会读的 providers / queue)。
 *  busySessions 只列演示链在飞的会话(Windows 把 touch 过的会话全列进去 → 静止态工具栏也「运行中」, 这正是本棒要修的自相矛盾)。 */
export function demoState(chatProvider: string, busySessions: string[], approvalPending: boolean): StateResp {
  return {
    daemonVersion: 'fake-0.0.0',
    desktop: true,
    model: providerModel(chatProvider),
    chatProvider: chatProvider,
    locale: 'zh',
    busySessions: busySessions,
    approvalPending: approvalPending,
    queue: [] as string[],
    settings: { approval: 'ask' } as SettingsResp,
    workspace: { id: 'ws-demo', name: 'demo-workspace', path: 'C:\\demo' } as WsItem,
    providers: providersDetail(),
    providersDetail: providersDetail()
  } as StateResp
}

/** GET /api/workspaces(L484-490) */
export function demoWorkspaces(): WorkspacesResp {
  return { current: 'ws-demo', items: [{ id: 'ws-demo', name: 'demo-workspace', path: 'C:\\demo' } as WsItem] } as WorkspacesResp
}

/** GET /api/fs(L428-453) */
export function demoFs(path: string, withFiles: boolean): FsResp {
  const out: FsResp = { path: path, segments: [] as FsEntry[], parent: '', dirs: [] as FsEntry[], files: [] as FsEntry[] } as FsResp
  if (path === '') {
    out.path = ''
    out.dirs = [{ name: 'demo-workspace', path: 'C:\\demo' } as FsEntry]
    return out
  }
  const base = path.replace(/[\\/]$/, '')
  out.segments = [{ name: lastSeg(path), path: path } as FsEntry]
  out.dirs = [{ name: 'src', path: base + '\\src' } as FsEntry]
  if (withFiles) {
    out.files = [{ name: 'README.md', path: base + '\\README.md', rel: 'README.md' }, { name: 'package.json', path: base + '\\package.json', rel: 'package.json' }] as FsEntry[]
  }
  return out
}

function lastSeg(p: string): string {
  const parts = p.split(/[\\/]/).filter((s) => s !== '')
  return parts.length > 0 ? parts[parts.length - 1] : p
}

/** GET /api/fs/read(L455-469) */
export function demoFsRead(path: string): FsReadResp {
  return { path: path, rel: lastSeg(path), size: 42, text: '# demo workspace\n\n这是 fake host 的文件预览内容。\n' } as FsReadResp
}

export function demoFsSearch(q: string): FsSearchResp {
  const needle = q.trim().toLowerCase()
  const all: FsHit[] = [
    { rel: 'README.md', path: 'C:\\demo\\README.md', kind: 'file' },
    { rel: 'src/app.ts', path: 'C:\\demo\\src\\app.ts', kind: 'file' },
    { rel: 'docs/notes.md', path: 'C:\\demo\\docs\\notes.md', kind: 'file' }
  ]
  const hits: FsHit[] = []
  for (const f of all) {
    if (needle === '' || f.rel.toLowerCase().includes(needle)) {
      hits.push({ rel: f.rel, path: f.path, kind: f.kind } as FsHit)
    }
  }
  return { results: hits.slice(0, 20), truncated: false, total: hits.length } as FsSearchResp
}

/** GET /api/diff(L471-482) */
export function demoDiff(): DiffResp {
  return {
    git: true,
    cwd: 'C:\\demo',
    changed: [{ state: 'M', path: 'src/app.ts' } as DiffItem, { state: 'A', path: 'docs/notes.md' } as DiffItem],
    stat: ' src/app.ts      | 12 +++++++---\n docs/notes.md   |  4 ++++\n 2 files changed, 16 insertions(+), 3 deletions(-)'
  } as DiffResp
}

/** GET /api/cognitive(L558-566) */
export function demoCognitive(): CognitiveResp {
  return {
    memory: { layers: 3, entries: 12, contradictions: 0 } as CognitiveMemory,
    trajectories: 7,
    auditEvents: 21,
    worldModel: { version: 4, beliefs: 9, trusted: 5, brier: 0.31 } as CognitiveWorld,
    calibration: { predictions: 46, reliability: 0.72 } as CognitiveCalib
  } as CognitiveResp
}

/** GET /api/sessions/:id/export.md(L395-406) */
export function demoExportMarkdown(id: string): string {
  return '# hmharness 会话导出(fake)\n\n- 会话:' + id + '\n\n## 用户\n\n之前的任务(fake 预览)\n\n## 助手\n\n这是导出的回复预览(fake)。\n'
}

export interface ParsedUrl {
  pathname: string
  params: Record<string, string>
}

export function parseUrl(path: string): ParsedUrl {
  const qIndex = path.indexOf('?')
  const pathname = qIndex < 0 ? path : path.slice(0, qIndex)
  const params: Record<string, string> = {}
  if (qIndex >= 0) {
    for (const kv of path.slice(qIndex + 1).split('&')) {
      if (kv === '') {
        continue
      }
      const eq = kv.indexOf('=')
      const k = decodeURIComponent(eq < 0 ? kv : kv.slice(0, eq))
      params[k] = eq < 0 ? '' : decodeURIComponent(kv.slice(eq + 1).replace(/\+/g, ' '))
    }
  }
  return { pathname: pathname, params: params } as ParsedUrl
}

function cleanId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_:.@-]/g, '')
}

/** 演示链发的一条 hmh 信封(与内核 SSE 推送同形; 由 AppStore.handleFrame 解析) */
export class DemoEnvelope {
  schemaVersion: number = 1
  eventId: string = ''
  sessionId: string = ''
  runId: string = ''
  seq: number = 0
  occurredAt: string = ''
  kind: string = ''
  payload: Object = new DemoPay()
}

/** 演示链事件载荷(显式字段, 避开 ArkTS 对象字面量限制; 由 pay() 等工厂填充) */
export class DemoPay {
  approvalId: string = ''
  task: string = ''
  mode: string = ''
  name: string = ''
  argsPreview: string = ''
  isError: boolean = false
  outputPreview: string = ''
  risk: string = ''
  granted: boolean = false
  relPath: string = ''
  kind: string = ''
  title: string = ''
  text: string = ''
  turns: number = 0
  toolUses: number = 0
  artifact: DemoArtifact | null = null
}


/** artifact.created 载荷的嵌套对象(Reducer pay(extra,'artifact') 读它; 形状 = Windows fake-host.cjs {relPath,kind,title}) */
export class DemoArtifact {
  relPath: string = ''
  kind: string = ''
  title: string = ''
}
/** GET /api/sessions */
export interface SessionsResp { sessions: DemoSession[]; nextCursor: string | null }
/** POST /api/model */
export interface ModelResp { ok: boolean; model: string }
/** GET /api/remote-info */
export interface RemoteInfoResp { remote: boolean; addr: string }
/** GET /api/sessions/:id */
export interface SessionDetailResp { id: string; model: string; cwd: string; messages: DetailMsg[] }
/** 详情里的单条消息 */
export interface DetailMsg { role: string; text: string; tools: string[] }

/** /api 写操作的 ok 应答(显式字段) */
export class DemoOk {
  ok: boolean = true
  title: string = ''
  granted: boolean = false
  model: string = ''
  runId: string = ''
  images: number = 0
}

function okVal(): DemoOk {
  return new DemoOk()
}

function newPay(): DemoPay {
  return new DemoPay()
}

/** read_file 读 README(faux 工具第一步) */
function payReadStart(): DemoPay {
  const p = newPay()
  p.name = 'read_file'
  p.argsPreview = '{"path":"README.md"}'
  return p
}

function payReadDone(): DemoPay {
  const p = newPay()
  p.name = 'read_file'
  p.outputPreview = '# demo'
  return p
}

/** write_file 写 out.txt(审批通过后) */
function payWriteStart(): DemoPay {
  const p = newPay()
  p.name = 'write_file'
  p.argsPreview = '{"path":"out.txt"}'
  return p
}

function payWriteDone(): DemoPay {
  const p = newPay()
  p.name = 'write_file'
  p.outputPreview = 'wrote 2 bytes'
  return p
}

function payRunStart(text: string, mode: string): DemoPay {
  const p = newPay()
  p.task = text
  p.mode = mode
  return p
}

function payApprovalRequired(approvalId: string): DemoPay {
  const p = newPay()
  p.approvalId = approvalId
  p.name = 'write_file'
  p.argsPreview = '{"path":"out.txt","content":"hi"}'
  p.risk = '写入工作区文件 out.txt(模拟)'
  return p
}

function payApprovalDone(approvalId: string, granted: boolean): DemoPay {
  const p = newPay()
  p.approvalId = approvalId
  p.granted = granted
  return p
}

function payArtifact(): DemoPay {
  const p = newPay()
  const a = new DemoArtifact()
  a.relPath = 'out.txt'
  a.kind = 'file'
  a.title = 'out.txt'
  p.artifact = a
  return p
}

function payRunDone(text: string, toolUses: number): DemoPay {
  const p = newPay()
  p.text = text
  p.turns = 1
  p.toolUses = toolUses
  return p
}

/** 待发的下一步(atMs = 距链起点的累计毫秒) */
interface DemoTimer {
  at: number
  fn: () => void
}

interface PendingRun {
  sessionId: string
  runId: string
  text: string
  mode: string
}

interface PendingApproval {
  sessionId: string
  runId: string
  text: string
  approvalId: string
}

/**
 * 假运行时实例(AppStore 持有一个; 进出演示模式时重建)。与 ApiClient 同签名的 getJson / postJson / getText,
 * 出错 reject ApiError(与 makeApiError 同口径: status / code / message / recoverable)。
 * 定时器用 setTimeout 真时钟(节奏 = Windows taskDelay 30ms); 事件经 onEmit 回调交给 AppStore.handleFrame。
 */
export class DemoRuntime {
  chatProvider: string = 'demo'
  readonly touched: string[] = []
  pending: PendingApproval | null = null
  onEmit: ((env: DemoEnvelope) => void) | null = null
  private seqByRun: Map<string, number> = new Map<string, number>()
  private runSeq: number = 0
  private timers: number[] = []
  private pendingRun: PendingRun | null = null
  private titles: Map<string, string> = new Map<string, string>()

  constructor() {
    for (const s of DEMO_SESSIONS) {
      this.touched.push(s.id)
      this.titles.set(s.id, s.title)
    }
  }

  /** 释放全部定时器(退出演示模式 / 切换会话前调; 防止定时器回调打到已关闭的 store) */
  dispose(): void {
    this.clearTimers()
    this.pending = null
    this.pendingRun = null
  }

  private clearTimers(): void {
    for (const t of this.timers) {
      clearTimeout(t)
    }
    this.timers = []
  }

  get busy(): boolean {
    return this.pending !== null || this.pendingRun !== null
  }

  // ---------- api 表面(与 ApiClient 同签名) ----------

  getJson<T>(path: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const hit = this.route('GET', parseUrl(path), null)
      if (hit instanceof ApiError) {
        reject(hit)
      } else {
        resolve(hit as T)
      }
    })
  }

  postJson<T>(path: string, body: object | null): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const hit = this.route('POST', parseUrl(path), body)
      if (hit instanceof ApiError) {
        reject(hit)
      } else {
        resolve(hit as T)
      }
    })
  }

  getText(path: string): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const u = parseUrl(path)
      if (u.pathname.endsWith('/export.md')) {
        const id = cleanId(decodeURIComponent(u.pathname.slice('/api/sessions/'.length, -'/export.md'.length)))
        if (!this.has(id)) {
          reject(this.err(404, 'session not found'))
        } else {
          resolve(demoExportMarkdown(id))
        }
        return
      }
      const hit = this.route('GET', u, null)
      if (hit instanceof ApiError) {
        reject(hit)
      } else {
        resolve(JSON.stringify(hit))
      }
    })
  }

  // ---------- 路由(照 fake-host.cjs 的 if 链) ----------

  private route(method: string, u: ParsedUrl, body: object | null): Object {
    const p = u.pathname
    if (method === 'GET' && p === '/api/state') {
      const busy: string[] = this.pendingRun !== null ? [this.pendingRun.sessionId] : []
      return demoState(this.chatProvider, busy, this.pending !== null)
    }
    if (method === 'GET' && p === '/api/workspaces') {
      return demoWorkspaces()
    }
    if (method === 'POST' && p === '/api/workspaces') {
      const b = this.body(body)
      const path = typeof b['path'] === 'string' ? b['path'] as string : ''
      return path === '' ? this.err(400, 'absolute path and name required') : this.err(409, 'workspace already registered')
    }
    if (method === 'POST' && p === '/api/workspaces/use') {
      const b = this.body(body)
      return b['id'] === 'ws-demo' ? demoWorkspaces() : this.err(404, 'workspace not found')
    }
    // POL3: 演示态只有当前这一个工作区 —— 内核的两条拒删原文(at least one workspace must remain / cannot delete the active workspace)
    if (method === 'POST' && p === '/api/workspaces/delete') {
      return this.err(400, 'cannot delete the active workspace')
    }
    if (method === 'GET' && p === '/api/sessions') {
      return { sessions: this.list(), nextCursor: null } as SessionsResp
    }
    if (method === 'GET' && p.startsWith('/api/sessions/')) {
      return this.sessionDetail(p)
    }
    if (method === 'POST' && p.startsWith('/api/sessions/') && p.endsWith('/rename')) {
      return this.rename(p, body)
    }
    if (method === 'POST' && p.startsWith('/api/sessions/') && (p.endsWith('/archive') || p.endsWith('/delete'))) {
      return this.remove(p)
    }
    if (method === 'POST' && p === '/api/model') {
      const b = this.body(body)
      const name = typeof b['name'] === 'string' ? (b['name'] as string).trim() : ''
      if (providerModel(name) === 'fake-model') {
        return this.err(404, 'provider not found')
      }
      this.chatProvider = name
      return { ok: true, model: providerModel(name) } as ModelResp
    }
    if (method === 'POST' && p === '/api/task') {
      const runId = this.startTask(body)
      if (runId === '') {
        return this.lastTaskError as Object
      }
      const tr = okVal()
      tr.runId = runId
      return tr
    }
    if (method === 'POST' && p === '/api/approve') {
      return this.approve(body)
    }
    if (method === 'POST' && p === '/api/interrupt') {
      this.interrupt()
    return okVal()
    }
    if (method === 'POST' && (p === '/api/inject' || p === '/api/providers')) {
    return okVal()
    }
    // FIX-22 B1: POST /api/config 故意不路由 → 404(Windows fake-host.ts 没有这个路由, L551 fallthrough「no route POST /api/config」)。
    //   旧实现回 ok → WorkspacePane.switchApproval 把本地翻成 auto → 演示态工具栏冒出「自动批准」徽章, 而 /api/state 永远报 ask(自相矛盾)。
    if (method === 'GET' && p === '/api/fs') {
      return demoFs(u.params['path'] ?? '', u.params['files'] === '1')
    }
    if (method === 'GET' && p === '/api/fs/read') {
      const pp = u.params['path'] ?? ''
      return pp === '' ? this.err(400, 'path required') : demoFsRead(pp)
    }
    if (method === 'GET' && p === '/api/fs/search') {
      return demoFsSearch(u.params['q'] ?? '')
    }
    if (method === 'GET' && p === '/api/diff') {
      return demoDiff()
    }
    if (method === 'GET' && p === '/api/cognitive') {
      return demoCognitive()
    }
    if (method === 'GET' && p === '/api/remote-info') {
      return { remote: false, addr: '' } as RemoteInfoResp
    }
    return this.err(404, 'not found')
  }

  private lastTaskError: ApiError | null = null

  private body(b: object | null): Record<string, Object> {
    if (b !== null) {
      return b as Record<string, Object>
    }
    const empty: Record<string, Object> = {}
    return empty
  }

  private err(status: number, message: string): ApiError {
    return new ApiError(status, 'SCHEMA_MISMATCH', message, false)
  }

  private has(id: string): boolean {
    return this.touched.indexOf(id) >= 0
  }

  private sample(id: string): DemoSession | null {
    for (const s of DEMO_SESSIONS) {
      if (s.id === id) {
        return s
      }
    }
    return null
  }

  private ephemeral(id: string): DemoSession {
    return mkSession(id, '', 1, '2026-12-04T00:18:00.000Z')
  }

  private row(id: string): DemoSession {
    const s = this.sample(id)
    if (s === null) {
      return this.ephemeral(id)
    }
    const t = this.titles.get(id)
    if (t !== undefined) {
      s.title = t
    }
    return s
  }

  /** GET /api/sessions(L365-381): 已 touch 的全部 id(只读; 已删除的示例不再回来) */
  private list(): DemoSession[] {
    const out: DemoSession[] = []
    for (const id of this.touched) {
      out.push(this.row(id))
    }
    return out
  }

  private touch(id: string): void {
    if (!this.has(id)) {
      this.touched.push(id)
    }
  }

  private sessionDetail(p: string): Object {
    const id = cleanId(decodeURIComponent(p.slice('/api/sessions/'.length)))
    if (!this.has(id)) {
      return this.err(404, 'session not found')
    }
    if (id === 'demo-out') {
      // FIX-22 B2: 种子会话 = Windows seedStream 实时流(用户行 / 工具卡 / 助手 Markdown / 回合汇总), 经 onEmit 走与 SSE 推送相同的 handleFrame 路径
      for (const env of demoSeedFrames(id)) {
        if (this.onEmit !== null) {
          this.onEmit(env)
        }
      }
      const empty: DetailMsg[] = []
      return { id: id, model: 'fake-model', cwd: 'C:\\demo', messages: empty } as SessionDetailResp
    }
    const msgs = demoMessages(id)
    const out: DetailMsg[] = []
    for (const m of msgs) {
      out.push({ role: m.role, text: m.text, tools: m.tools } as DetailMsg)
    }
    return { id: id, model: 'fake-model', cwd: 'C:\\demo', messages: out } as SessionDetailResp
  }

  private rename(p: string, body: object | null): Object {
    const id = cleanId(decodeURIComponent(p.slice('/api/sessions/'.length, -'/rename'.length)))
    const b = this.body(body)
    const title = typeof b['title'] === 'string' ? (b['title'] as string).slice(0, 120) : ''
    if (!this.has(id)) {
      return this.err(404, 'session not found')
    }
    if (title === '') {
      return this.err(400, 'title required')
    }
    this.titles.set(id, title)
    const r = okVal()
    r.title = title
    return r
  }

  private remove(p: string): Object {
    const parts = p.slice('/api/sessions/'.length).split('/')
    const op = parts.length > 1 ? parts[1] : ''
    const id = cleanId(decodeURIComponent(parts.length > 0 ? parts[0] : ''))
    if (id === '' || (op !== 'archive' && op !== 'delete')) {
      return this.err(404, 'bad op')
    }
    if (!this.has(id)) {
      return this.err(404, 'session not found')
    }
    this.touched.splice(this.touched.indexOf(id), 1)
    return okVal()
  }

  // ---------- 演示链(照 fake-host.cjs runTask L103-166) ----------

  private emit(sessionId: string, runId: string, kind: string, payload: DemoPay): void {
    const key = sessionId + '\0' + runId
    const prev = this.seqByRun.get(key)
    const seq = (prev === undefined ? 0 : prev) + 1
    this.seqByRun.set(key, seq)
    const env = new DemoEnvelope()
    env.eventId = 'demo-' + runId + '-' + seq.toString()
    env.sessionId = sessionId
    env.runId = runId
    env.seq = seq
    env.occurredAt = new Date().toISOString()
    env.kind = kind
    env.payload = payload
    if (this.onEmit !== null) {
      this.onEmit(env)
    }
  }

  private later(ms: number, fn: () => void): void {
    const id = setTimeout(() => {
      const i = this.timers.indexOf(id)
      if (i >= 0) {
        this.timers.splice(i, 1)
      }
      fn()
    }, ms)
    this.timers.push(id)
  }

  private finish(run: PendingRun, answer: string, toolUses: number): void {
    if (this.pendingRun === run) {
      this.pendingRun = null
    }
    this.emit(run.sessionId, run.runId, 'artifact.created', payArtifact())
    this.emit(run.sessionId, run.runId, 'run.completed', payRunDone(answer, toolUses))
  }

  /** POST /api/task: 立即发 run.started, 其余按 taskDelay 入队; 返回 runId(空 = 校验失败, 见 lastTaskError) */
  private startTask(body: object | null): string {
    const b = this.body(body)
    const text = typeof b['text'] === 'string' ? b['text'] as string : ''
    if (text === '') {
      this.lastTaskError = this.err(400, 'text required')
      return ''
    }
    const sidRaw = typeof b['sessionId'] === 'string' ? b['sessionId'] as string : ''
    const sessionId = sidRaw !== '' ? sidRaw : 'demo-web-' + Date.now().toString(36)
    const m = b['mode']
    const mode = m === 'auto' || m === 'yolo' ? m as string : 'ask'
    this.runSeq++
    const run: PendingRun = { sessionId: sessionId, runId: 'demo-run-' + this.runSeq.toString(36), text: text, mode: mode } as PendingRun
    // 同一会话上一条链若还在飞, 先停掉(真实内核会排队; 演示只保留最新一条)
    this.clearTimers()
    this.pending = null
    this.touch(sessionId)
    this.pendingRun = run
    this.emit(sessionId, run.runId, 'run.started', payRunStart(text, mode))
    this.later(DEMO_DELAY_MS, () => {
      this.emit(sessionId, run.runId, 'tool.started', payReadStart())
    })
    this.later(DEMO_DELAY_MS * 2, () => {
      this.emit(sessionId, run.runId, 'tool.completed', payReadDone())
    })
    this.later(DEMO_DELAY_MS * 3, () => {
      if (this.pendingRun !== run) {
        return
      }
      if (mode === 'ask') {
        const approvalId = 'ap-' + Math.random().toString(36).slice(2, 8)
        this.emit(sessionId, run.runId, 'approval.required', payApprovalRequired(approvalId))
        this.pending = { sessionId: sessionId, runId: run.runId, text: text, approvalId: approvalId } as PendingApproval
      } else {
        this.finish(run, 'echo: ' + text, 1)
      }
    })
    return run.runId
  }

  /** POST /api/approve(L291-306): 批准 → approval.done + write_file 两步 + 汇总(60ms 后); 拒绝 → approval.done + 汇总 */
  private approve(body: object | null): Object {
    const b = this.body(body)
    const sid = typeof b['sessionId'] === 'string' ? b['sessionId'] as string : ''
    const run = this.pendingRun
    if (this.pending === null || run === null || (sid !== '' && this.pending.sessionId !== sid)) {
      return this.err(404, 'no approval pending')
    }
    const pend = this.pending
    this.pending = null
    const granted = b['granted'] === true
    const psid: string = pend.sessionId
    const prun: string = pend.runId
    const ptext: string = pend.text
    const paid: string = pend.approvalId
    this.emit(psid, prun, 'approval.done', payApprovalDone(paid, granted))
    if (granted) {
      this.emit(psid, prun, 'tool.started', payWriteStart())
      this.later(DEMO_DELAY_MS, () => {
        this.emit(psid, prun, 'tool.completed', payWriteDone())
      })
      this.later(DEMO_DELAY_MS * 2, () => {
        if (this.pendingRun === run) {
          this.finish(run, 'echo: ' + ptext + '(已执行写入)', 3)
        }
      })
    } else {
      this.finish(run, 'echo: ' + ptext + '(审批被拒绝,未执行写入)', 1)
    }
    const okOut = okVal()
    okOut.granted = granted
    return okOut
  }

  /** POST /api/interrupt: Windows 只回 ok; 这里清队列 + 发 run.completed「(已停止)」让胶囊 / 检查器回到空闲 */
  private interrupt(): void {
    const run = this.pendingRun
    this.clearTimers()
    this.pending = null
    this.pendingRun = null
    if (run !== null) {
      const rsid: string = run.sessionId
      const rrun: string = run.runId
      const rtext: string = run.text
      this.emit(rsid, rrun, 'run.completed', payRunDone('echo: ' + rtext + '(已停止)', 1))
    }
  }
}
