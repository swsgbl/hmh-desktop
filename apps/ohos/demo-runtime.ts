/**
 * FIX-14 demo-mode client-side fake runtime (pure logic, zero ArkUI deps; ArkTS twin = model/DemoRuntime.ets).
 *
 * Baseline = Windows fake host (wtA7 packages/host-adapter/src/fake-host.ts
 * -> apps/desktop/resources/fake-host.cjs). On Windows the demo mode (mode 'fake') is served by a LOCAL
 * fake host that answers with the SAME /api shapes as the real kernel; the renderer has no built-in data.
 * KaihongOS has no local host, so this module answers at the client api layer (store.api()).
 * The real-mode code path is untouched.
 *
 * Facts copied verbatim from fake-host.cjs:
 *   GET  /api/state        L206-227 daemonVersion 'fake-0.0.0', model 'fake-m', chatProvider 'demo', locale 'zh',
 *                                 busySessions = touched sessions (first 2), approvalPending, settings.approval 'ask',
 *                                 workspace {id 'ws-demo', name 'demo-workspace', path 'C:\\demo'}, providersDetail x2
 *   GET  /api/workspaces   L484-490 current 'ws-demo' + 1 item
 *   GET  /api/sessions     L365-381 only touched sessions (title '' task '' outcome ok turns 1 toolUses 1 cwd C:\\demo)
 *   GET  /api/sessions/:id L409-426 two messages (user: previous task fake preview / assistant: fake reply preview)
 *   GET  /api/fs L428-453, /api/fs/read L455-469, /api/fs/search L546-556, /api/diff L471-482, /api/cognitive L558-566
 *   runTask L103-166       taskDelay 30ms: run.started -> tool.started read_file -> tool.completed '# demo' ->
 *                            ask mode: approval.required write_file risk "write workspace file out.txt (simulated)"
 *                              granted -> tool.started write_file -> tool.completed 'wrote 2 bytes' -> finishRun('echo: X (written)', 3) after 60ms
 *                              denied  -> finishRun('echo: X (approval denied, nothing written)', 1)
 *                            non-ask -> finishRun('echo: X', 1);  finishRun = artifact.created out.txt + run.completed{turns 1, toolUses}
 *
 * Differences from Windows (recorded in RESUME): the Windows fake host starts with ZERO sessions and has no
 * preset sample sessions. KaihongOS adds 3 sample sessions (demo wording) so the demo sidebar has content.
 * Interrupt: Windows only answers ok and emits nothing; KaihongOS also emits run.completed '(stopped)' so the
 * running pill is cleared.
 */

export const DEMO_DELAY_MS = 30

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

/** FIX-22 B2: Windows seedStream 原文(parity.ts L17 MD.zh / L30 task), 导出 main 之前的流区内容 */
export const DEMO_SEED_TASK = '给代码块加一个拷贝按钮'
export const DEMO_SEED_MD = ['改动已完成,小结如下:', '', '## 说明', '', '- 新增 \u0060parseBlocks\u0060 解析器', '- 代码块带拷贝按钮', '', '\u0060\u0060\u0060ts', 'export const answer = 42;', '\u0060\u0060\u0060'].join('\n')

/** FIX-22 B2: 种子会话打开时回放的事件帧(= parity.ts L31-34 fakeEmit 同序同载荷, sessionId 指向 demo-out;
 *  occurredAt 固定相差 1ms → 工具卡「read_file 1ms」与 Windows 导出同名; eventId 固定保证截图稳定) */
export function demoReplay(sessionId: string): Record<string, Object>[] {
  const at0 = '2026-12-04T00:18:00.000Z'
  const at1 = '2026-12-04T00:18:00.001Z'
  const runId = 'demo-seed'
  return [
    { kind: 'run.started', eventId: 'demo-seed-1', sessionId, runId, seq: 1, occurredAt: at0, payload: { task: DEMO_SEED_TASK, mode: 'auto' } },
    { kind: 'tool.started', eventId: 'demo-seed-2', sessionId, runId, seq: 2, occurredAt: at0, payload: { name: 'read_file', argsPreview: JSON.stringify({ path: 'README.md' }) } },
    { kind: 'tool.completed', eventId: 'demo-seed-3', sessionId, runId, seq: 3, occurredAt: at1, payload: { name: 'read_file', isError: false, outputPreview: '# demo workspace' } },
    { kind: 'run.completed', eventId: 'demo-seed-4', sessionId, runId, seq: 4, occurredAt: at1, payload: { text: DEMO_SEED_MD, turns: 1, toolUses: 1 } }
  ]
}

/** Sample sessions (KaihongOS addition, see header). Fixed timestamps keep screenshots stable. */
export const DEMO_SESSIONS: DemoSession[] = [
  {
    id: 'demo-hello', title: '演示: 读取 README', task: '', outcome: 'ok', turns: 1, toolUses: 1,
    time: '2026-12-04T10:20:00.000Z', cwd: 'C:\\demo', branch: '',
    createdAt: '2026-12-04T10:20:00.000Z', updatedAt: '2026-12-04T10:20:00.000Z'
  },
  {
    id: 'demo-out', title: '新会话', task: '', outcome: 'ok', turns: 1, toolUses: 1,
    time: '2026-12-04T00:18:00.000Z', cwd: 'C:\\demo', branch: '',
    createdAt: '2026-12-04T00:18:00.000Z', updatedAt: '2026-12-04T00:18:00.000Z'
  },
  {
    id: 'demo-notes', title: '演示: 整理笔记', task: '', outcome: 'ok', turns: 1, toolUses: 2,
    time: '2026-12-03T16:45:00.000Z', cwd: 'C:\\demo', branch: '',
    createdAt: '2026-12-03T16:45:00.000Z', updatedAt: '2026-12-03T16:45:00.000Z'
  }
]

/** Message content shown when a sample session is opened (first entry = Windows fake-host detail verbatim). */
export const DEMO_DETAILS: Record<string, Record<string, Object>[]> = {
  'demo-hello': [
    { role: 'user', text: '之前的任务(fake 预览)', tools: [] },
    { role: 'assistant', text: '这是历史会话的回复预览(fake)。', tools: ['read_file'] }
  ],
  // FIX-22 B2: 种子会话 = Windows parity.ts seedStream(L22-36)同一轮任务; 打开时由 demoReplay 以 SSE 同路径回放 4 帧(见 demoReplay)
  'demo-out': [
    { role: 'user', text: DEMO_SEED_TASK, tools: [] },
    { role: 'assistant', text: DEMO_SEED_MD, tools: ['read_file'] }
  ],
  'demo-notes': [
    { role: 'user', text: '把 docs/notes.md 里的 demo 要点整理一下', tools: [] },
    { role: 'assistant', text: '已整理 demo 要点并追加到 docs/notes.md(fake 预览)。', tools: ['read_file', 'write_file'] }
  ]
}

const DEMO_WS = { id: 'ws-demo', name: 'demo-workspace', path: 'C:\\demo' }
const DEMO_PROVIDERS = [
  { name: 'demo', model: 'fake-m', baseUrl: 'http://127.0.0.1:9/v1', hasKey: true, keyTail: '1234', purposes: ['chat'] },
  { name: 'demo-vision', model: 'fake-m-vision', baseUrl: 'http://127.0.0.1:9/v1', hasKey: true, keyTail: '5678', purposes: ['chat'] }
]

export function providerModel(name: string): string {
  for (const p of DEMO_PROVIDERS) {
    if (p.name === name) {
      return p.model
    }
  }
  return 'fake-model'
}

/** GET /api/state (fake-host.cjs L206-227; also carries `providers` + `queue` because guardState reads them) */
export function demoState(chatProvider: string, busySessions: string[], approvalPending: boolean): Record<string, Object> {
  return {
    daemonVersion: 'fake-0.0.0',
    desktop: true as Object,
    model: providerModel(chatProvider),
    chatProvider: chatProvider,
    locale: 'zh',
    busySessions: busySessions,
    approvalPending: approvalPending,
    queue: [] as string[],
    settings: { approval: 'ask' } as Object,
    workspace: DEMO_WS as Object,
    providers: DEMO_PROVIDERS.slice() as Object[],
    providersDetail: DEMO_PROVIDERS.slice() as Object[]
  }
}

/** GET /api/workspaces (L484-490) */
export function demoWorkspaces(): Record<string, Object> {
  return { current: DEMO_WS.id, items: [DEMO_WS] as Object[] }
}

export interface DemoEvent {
  kind: string
  payload: Record<string, Object>
}

/** One scheduled emission: `atMs` is the cumulative offset from the start of the chain. */
export interface DemoStep {
  atMs: number
  event: DemoEvent
}

export class DemoApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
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
      params[decodeURIComponent(eq < 0 ? kv : kv.slice(0, eq))] = eq < 0 ? '' : decodeURIComponent(kv.slice(eq + 1).replace(/\+/g, ' '))
    }
  }
  return { pathname: pathname, params: params }
}

function cleanId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_:.@-]/g, '')
}

/** GET /api/fs (L428-453) */
export function demoFs(path: string, withFiles: boolean): Record<string, Object> {
  if (path === '') {
    return { path: '', segments: [] as Object[], parent: '', dirs: [{ name: 'demo-workspace', path: 'C:\\demo' }] } as Record<string, Object>
  }
  const base = path.replace(/[\\/]$/, '')
  const out: Record<string, Object> = {
    path: path,
    segments: [{ name: path.split(/[\\/]/).filter(Boolean).pop() ?? path, path: path }],
    parent: '',
    dirs: [{ name: 'src', path: base + '\\src' }]
  }
  if (withFiles) {
    out['files'] = [
      { name: 'README.md', path: base + '\\README.md', rel: 'README.md' },
      { name: 'package.json', path: base + '\\package.json', rel: 'package.json' }
    ]
  }
  return out
}

/** GET /api/fs/read (L455-469) */
export function demoFsRead(path: string): Record<string, Object> {
  return { path: path, rel: path.split(/[\\/]/).pop() ?? path, size: 42, text: '# demo workspace\n\n这是 fake host 的文件预览内容。\n' }
}

/** GET /api/fs/search (L546-556) */
export function demoFsSearch(q: string): Record<string, Object> {
  const needle = q.trim().toLowerCase()
  const all = [
    { rel: 'README.md', path: 'C:\\demo\\README.md', kind: 'file' },
    { rel: 'src/app.ts', path: 'C:\\demo\\src\\app.ts', kind: 'file' },
    { rel: 'docs/notes.md', path: 'C:\\demo\\docs\\notes.md', kind: 'file' }
  ]
  const hits = needle === '' ? all : all.filter((f) => f.rel.toLowerCase().includes(needle))
  return { results: hits.slice(0, 20), truncated: false, total: hits.length }
}

/** GET /api/diff (L471-482) */
export function demoDiff(): Record<string, Object> {
  return {
    git: true,
    cwd: 'C:\\demo',
    changed: [{ state: 'M', path: 'src/app.ts' }, { state: 'A', path: 'docs/notes.md' }],
    stat: ' src/app.ts      | 12 +++++++---\n docs/notes.md   |  4 ++++\n 2 files changed, 16 insertions(+), 3 deletions(-)'
  }
}

/** GET /api/cognitive (L558-566) */
export function demoCognitive(): Record<string, Object> {
  return {
    memory: { layers: 3, entries: 12, contradictions: 0 },
    trajectories: 7,
    auditEvents: 21,
    worldModel: { version: 4, beliefs: 9, trusted: 5, brier: 0.31 },
    calibration: { predictions: 46, reliability: 0.72 }
  }
}

/** GET /api/sessions/:id/export.md (L395-406) */
export function demoExportMarkdown(id: string): string {
  return '# hmharness 会话导出(fake)\n\n- 会话:' + id + '\n\n## 用户\n\n之前的任务(fake 预览)\n\n## 助手\n\n这是导出的回复预览(fake)。\n'
}

/**
 * The fake runtime instance. One instance per demo session (held by AppStore).
 * Timer model: steps are scheduled with `schedule(fn, ms)`; unit tests inject a fake clock that advances
 * `now` and fires due timers in order, so the chain order and cadence are deterministic.
 */
export class DemoRuntime {
  /** Current chat provider (POST /api/model switches it; affects state.model) */
  chatProvider: string = 'demo'
  /** Touched session ids (= Windows sessions Map; /api/sessions lists exactly these, in insertion order) */
  readonly touched: string[] = []
  /** Pending approval (set by approval.required, cleared by approve/interrupt) */
  pending: { sessionId: string, runId: string, text: string } | null = null
  /** All hmh envelopes emitted so far (sessionId, runId, seq, kind, payload) - the host feeds these to handleFrame */
  readonly emitted: Record<string, Object>[] = []
  private seqByRun: Map<string, number> = new Map<string, number>()
  private runSeq = 0
  private timers: { at: number; fn: () => void }[] = []
  private clock: number = 0
  private readonly schedule: (fn: () => void, ms: number) => number

  constructor(schedule?: (fn: () => void, ms: number) => number) {
    this.schedule = schedule ?? defaultSchedule
    for (const s of DEMO_SESSIONS) {
      this.touched.push(s.id)
    }
  }

  // ---------- api surface (same signatures as ApiClient.getJson / postJson / getText) ----------

  getJson(path: string): Promise<Object> {
    return new Promise<Object>((resolve, reject) => {
      const hit = this.route('GET', parseUrl(path), null)
      if (hit instanceof DemoApiError) {
        reject(hit)
      } else {
        resolve(hit)
      }
    })
  }

  postJson(path: string, body: object | null): Promise<Object> {
    return new Promise<Object>((resolve, reject) => {
      const hit = this.route('POST', parseUrl(path), body)
      if (hit instanceof DemoApiError) {
        reject(hit)
      } else {
        resolve(hit)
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
      if (hit instanceof DemoApiError) {
        reject(hit)
      } else {
        resolve(JSON.stringify(hit))
      }
    })
  }

  // ---------- routing (mirrors the if-chain of fake-host.cjs) ----------

  private route(method: string, u: ParsedUrl, body: object | null): Object | DemoApiError {
    const p = u.pathname
    if (method === 'GET' && p === '/api/state') {
      // Windows: busySessions = every touched session (slice 0..2) -> toolbar always "running" even when idle.
      // That is the self-contradiction this task removes: here busySessions = sessions with a chain in flight only,
      // so toolbar run pill and inspector "run state" read the same source and agree.
      const busy = this.busy && this.pendingRun !== null ? [this.pendingRun.sessionId] : []
      return demoState(this.chatProvider, busy, this.pending !== null)
    }
    if (method === 'GET' && p === '/api/workspaces') {
      return demoWorkspaces()
    }
    if (method === 'POST' && p === '/api/workspaces') {
      return this.addWorkspace(body)
    }
    if (method === 'POST' && p === '/api/workspaces/use') {
      return this.useWorkspace(body)
    }
    if (method === 'GET' && p === '/api/sessions') {
      return { sessions: this.list(), nextCursor: null as Object }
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
      return this.setModel(body)
    }
    if (method === 'POST' && p === '/api/task') {
      const hit = this.startTask(body)
      return hit instanceof DemoApiError ? hit : { ok: true as Object, runId: hit as Object, images: 0 as Object }
    }
    if (method === 'POST' && p === '/api/approve') {
      return this.approve(body)
    }
    if (method === 'POST' && p === '/api/interrupt') {
      this.interrupt()
      return { ok: true as Object }
    }
    if (method === 'POST' && p === '/api/inject') {
      return { ok: true as Object }
    }
    if (method === 'POST' && p === '/api/providers') {
      // Providers upsert is supported (fake-host.ts L493-546).
      return { ok: true as Object }
    }
    // FIX-22 B1: POST /api/config 故意不路由 → 404(Windows fake-host.ts 没有这个路由, L551 fallthrough「no route POST /api/config」)。
    //   旧实现回 ok → switchApproval 把本地翻成 auto → 演示态工具栏冒出「自动批准」徽章, 而 /api/state 永远报 ask(自相矛盾)。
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
      return { remote: false as Object, addr: '' as Object }
    }
    return this.err(404, 'not found')
  }

  private err(status: number, message: string): DemoApiError {
    return new DemoApiError(status, 'SCHEMA_MISMATCH', message)
  }

  private has(id: string): boolean {
    return this.touched.indexOf(id) >= 0
  }

  private touch(id: string): DemoSession {
    const hit = DEMO_SESSIONS.find((s) => s.id === id)
    if (this.has(id)) {
      return hit !== undefined ? hit : this.ephemeral(id)
    }
    this.touched.push(id)
    return hit !== undefined ? hit : this.ephemeral(id)
    return this.ephemeral(id)
  }

  /** A session created by a demo send (Windows touch() L94-102: title '' turns 1 toolUses 1 cwd C:\\demo) */
  private ephemeral(id: string): DemoSession {
    return { id: id, title: '', task: '', outcome: 'ok', turns: 1, toolUses: 1, time: DEMO_SESSIONS[1].time, cwd: 'C:\\demo', branch: '', createdAt: DEMO_SESSIONS[1].time, updatedAt: DEMO_SESSIONS[1].time }
  }

  /** GET /api/sessions (L365-381): every touched id, newest first (the sidebar sorts by updatedAt anyway) */
  private list(): DemoSession[] {
    const out: DemoSession[] = []
    for (const id of this.touched) {
      const hit = DEMO_SESSIONS.find((s) => s.id === id)
      out.push(hit !== undefined ? hit : this.touch(id))
    }
    return out
  }

  private sessionDetail(p: string): Object | DemoApiError {
    const seg = decodeURIComponent(p.slice('/api/sessions/'.length))
    const id = cleanId(seg)
    if (!this.has(id)) {
      return this.err(404, 'session not found')
    }
    if (id === 'demo-out') {
      // FIX-22 B2: 种子会话 = Windows seedStream 实时流(用户行 / 工具卡 / 助手 Markdown / 回合汇总), 以 SSE 同路径回放
      for (const env of demoReplay(id)) this.emitted.push(env)
      return { id: id, model: 'fake-model', cwd: 'C:\\demo', messages: [] }
    }
    const msgs = DEMO_DETAILS[id] ?? DEMO_DETAILS['demo-hello']
    return { id: id, model: 'fake-model', cwd: 'C:\\demo', messages: msgs.map((m) => ({ role: m['role'], text: m['text'], tools: m['tools'] })) }
  }

  private rename(p: string, body: object | null): Object | DemoApiError {
    const id = cleanId(decodeURIComponent(p.slice('/api/sessions/'.length, -'/rename'.length)))
    const title = typeof (body as Record<string, Object>)['title'] === 'string' ? ((body as Record<string, Object>)['title'] as string).slice(0, 120) : ''
    if (!this.has(id)) {
      return this.err(404, 'session not found')
    }
    if (title === '') {
      return this.err(400, 'title required')
    }
    const hit = DEMO_SESSIONS.find((s) => s.id === id)
    if (hit !== undefined) {
      hit.title = title
    }
    return { ok: true as Object, title: title as Object }
  }

  private remove(p: string): Object | DemoApiError {
    const parts = p.slice('/api/sessions/'.length).split('/')
    const op = parts[1] ?? ''
    const id = cleanId(decodeURIComponent(parts[0] ?? ''))
    if (id === '' || (op !== 'archive' && op !== 'delete')) {
      return this.err(404, 'bad op')
    }
    if (!this.has(id)) {
      return this.err(404, 'session not found')
    }
    this.touched.splice(this.touched.indexOf(id), 1)
    return { ok: true as Object }
  }

  private addWorkspace(body: object | null): Object | DemoApiError {
    const b = (body ?? {}) as Record<string, Object>
    const path = typeof b['path'] === 'string' ? b['path'] as string : ''
    const name = typeof b['name'] === 'string' && b['name'] !== '' ? b['name'] as string : (path.split(/[\\/]/).filter(Boolean).pop() ?? '')
    if (path === '' || name === '') {
      return this.err(400, 'absolute path and name required')
    }
    return this.err(409, 'workspace already registered')
  }

  private useWorkspace(body: object | null): Object | DemoApiError {
    const id = typeof (body ?? {})['id'] === 'string' ? (body ?? {})['id'] as string : ''
    return id === DEMO_WS.id ? demoWorkspaces() : this.err(404, 'workspace not found')
  }

  private setModel(body: object | null): Object | DemoApiError {
    const name = typeof (body as Record<string, Object>)['name'] === 'string' ? ((body as Record<string, Object>)['name'] as string).trim() : ''
    if (providerModel(name) === 'fake-model') {
      return this.err(404, 'provider not found')
    }
    this.chatProvider = name
    return { ok: true as Object, model: providerModel(name) as Object }
  }

  // ---------- demo chain (fake-host.cjs runTask L103-166) ----------

  private emit(sessionId: string, runId: string, kind: string, payload: Record<string, Object>): void {
    const key = sessionId + '\0' + runId
    const seq = (this.seqByRun.get(key) ?? 0) + 1
    this.seqByRun.set(key, seq)
    this.emitted.push({ sessionId: sessionId, runId: runId, seq: seq, kind: kind, payload: payload })
  }

  private later(atMs: number, fn: () => void): void {
    this.schedule(fn, Math.max(0, atMs - this.clock))
  }

  /** POST /api/task: emits run.started immediately, queues the rest at taskDelay cadence. Returns runId or error. */
  startTask(body: object | null): string | DemoApiError {
    const b = (body ?? {}) as Record<string, Object>
    const text = typeof b['text'] === 'string' ? b['text'] as string : ''
    if (text === '') {
      return this.err(400, 'text required')
    }
    const sessionId = typeof b['sessionId'] === 'string' && b['sessionId'] !== '' ? b['sessionId'] as string : 'demo-web-' + Date.now().toString(36)
    const mode = b['mode'] === 'auto' || b['mode'] === 'yolo' ? b['mode'] as string : 'ask'
    this.runSeq++
    const runId = 'demo-run-' + this.runSeq.toString(36)
    this.touch(sessionId)
    this.emit(sessionId, runId, 'run.started', { task: text, mode: mode })
    const finish = (answer: string, toolUses: number): void => {
      this.emit(sessionId, runId, 'artifact.created', { artifact: { relPath: 'out.txt', kind: 'file', title: 'out.txt' } })
      this.emit(sessionId, runId, 'run.completed', { text: answer, turns: 1, toolUses: toolUses })
    }
    this.later(DEMO_DELAY_MS, () => {
      this.emit(sessionId, runId, 'tool.started', { name: 'read_file', argsPreview: '{"path":"README.md"}' })
    })
    this.later(DEMO_DELAY_MS * 2, () => {
      this.emit(sessionId, runId, 'tool.completed', { name: 'read_file', isError: false, outputPreview: '# demo' })
    })
    if (mode === 'ask') {
      this.later(DEMO_DELAY_MS * 3, () => {
        const approvalId = 'ap-' + Math.random().toString(36).slice(2, 8)
        this.emit(sessionId, runId, 'approval.required', {
          approvalId: approvalId, tool: 'write_file', argsPreview: '{"path":"out.txt","content":"hi"}',
          risk: '写入工作区文件 out.txt(模拟)'
        })
        this.pending = { sessionId: sessionId, runId: runId, text: text }
      })
    } else {
      this.later(DEMO_DELAY_MS * 3, () => finish('echo: ' + text, 1))
    }
    this.pendingRun = { sessionId: sessionId, runId: runId, text: text, mode: mode, finish: finish }
    return runId
  }

  private pendingRun: { sessionId: string, runId: string, text: string, mode: string, finish: (a: string, n: number) => void } | null = null

  /** POST /api/approve (L291-306): granted -> write_file two steps + summary after 2*delay; denied -> summary immediately */
  approve(body: object | null): Object | DemoApiError {
    const b = (body ?? {}) as Record<string, Object>
    const sid = typeof b['sessionId'] === 'string' ? b['sessionId'] as string : ''
    if (this.pending === null || (sid !== '' && this.pending.sessionId !== sid)) {
      return this.err(404, 'no approval pending')
    }
    const pend = this.pending
    const run = this.pendingRun
    this.pending = null
    const granted = b['granted'] === true
    if (granted && run !== null) {
      this.emit(pend.sessionId, pend.runId, 'approval.done', { approvalId: this.lastApprovalId(pend.runId), granted: true })
      this.emit(pend.sessionId, pend.runId, 'tool.started', { name: 'write_file', argsPreview: '{"path":"out.txt"}' })
      this.later(DEMO_DELAY_MS, () => {
        this.emit(pend.sessionId, pend.runId, 'tool.completed', { name: 'write_file', isError: false, outputPreview: 'wrote 2 bytes' })
      })
      this.later(DEMO_DELAY_MS * 2, () => run.finish('echo: ' + pend.text + '(已执行写入)', 3))
    } else if (run !== null) {
      this.emit(pend.sessionId, pend.runId, 'approval.done', { approvalId: this.lastApprovalId(pend.runId), granted: false })
      run.finish('echo: ' + pend.text + '(审批被拒绝,未执行写入)', 1)
    }
    return { ok: true as Object, granted: granted as Object }
  }

  private lastApprovalId(runId: string): string {
    for (let i = this.emitted.length - 1; i >= 0; i--) {
      const e = this.emitted[i]
      if (e['runId'] === runId && e['kind'] === 'approval.required') {
        return (e['payload'] as Record<string, Object>)['approvalId'] as string
      }
    }
    return ''
  }

  /** POST /api/interrupt: Windows answers ok only; here also drop queued steps and emit run.completed '(stopped)'. */
  interrupt(): void {
    const run = this.pendingRun
    this.timers = []
    this.pending = null
    this.pendingRun = null
    if (run !== null) {
      this.emit(run.sessionId, run.runId, 'run.completed', { text: 'echo: ' + run.text + '(已停止)', turns: 1, toolUses: 1 })
    }
  }

  /** Is a chain currently in flight (pending approval or queued timers)? */
  get busy(): boolean {
    return this.pending !== null || this.timers.length > 0
  }

  // ---------- fake clock (unit tests) ----------

  get now(): number {
    return this.clock
  }

  /** Advance the fake clock by ms, firing timers in due order. */
  advance(ms: number): void {
    const target = this.clock + ms
    for (;;) {
      let best = -1
      for (let i = 0; i < this.timers.length; i++) {
        if (this.timers[i].at <= target && (best < 0 || this.timers[i].at < this.timers[best].at)) {
          best = i
        }
      }
      if (best < 0) {
        break
      }
      const t = this.timers.splice(best, 1)[0]
      this.clock = Math.max(this.clock, t.at)
      t.fn()
    }
    this.clock = target
  }

  private scheduleFake(fn: () => void, ms: number): number {
    this.timers.push({ at: this.clock + ms, fn: fn })
    return this.timers.length
  }

  /** Build an instance driven by the fake clock (for tests). */
  static withFakeClock(): DemoRuntime {
    const rt = new DemoRuntime(undefined)
    ;(rt as unknown as { schedule: (fn: () => void, ms: number) => number }).schedule = (fn: () => void, ms: number): number => rt.scheduleFake(fn, ms)
    return rt
  }
}

function defaultSchedule(fn: () => void, ms: number): number {
  return setTimeout(fn, ms) as unknown as number
}
