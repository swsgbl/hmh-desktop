/**
 * LOC-F3v(Windows App.tsx commitRename / renderer/src/rename-reconcile.ts,NARROW5 + NARROW6):会话改名的「覆盖表」「待补存」与「第一个回合」的账本。
 *   runtime 里还没有的会话(本地新建、尚未发出首句话)改名时内核会 404(NOT_FOUND):Windows 把新名字记在覆盖表里(界面上显示它)、
 *   记成待补存、提示按成功;别的失败回滚、提示失败。
 *   调用方的线程号从不落盘 —— 内核到第一句话发出后才建自己的记录,记录号是它自己的,会话列表里拿得到。所以不按线程号再发,而是对账:
 *   待补存 ∧ 这个线程的第一个回合完整(首句话、起始时刻、结束时刻三样都有)时,拿会话列表来比,恰好一条对得上才按那一行的记录号改名;
 *   零条或多条都留着下一次再对,不猜。三个时机:这个线程的第一个回合结束时;每次会话列表刷新拿到结果之后;改名回 404 的那一刻(第一个回合已经完整才对)。
 *   纯换算 + 记账:不发请求、不写 AppStorage(取列表 / 改名 / 存上了这三个外部动作经 RenameLedgerDeps 由 AppStore 注入,单测换成假的)。
 */
import { ApiError } from '../net/ApiClient'
import { SessionInfo } from './Types'

/** 一次改名请求的结果:kind = 'saved'(存进去了)| 'notFound'(runtime 里还没有这个会话, 已记成待补存, 对调用方算存下)| 'failed'(error 带着错) */
export class RenameOutcome {
  kind: string = ''
  error: ApiError | null = null

  constructor(kind: string, error: ApiError | null) {
    this.kind = kind
    this.error = error
  }
}

export class RenameBody {
  title: string = ''
}

/** 一条待补存的改名。threadId 是调用方的线程号(本地新建 = web-<base36>), 不是内核的记录号 */
export class PendingRename {
  threadId: string = ''
  title: string = ''
  cwd: string = ''
}

/** 一个线程的第一个回合:内核那条记录是它建的, 列表里的 task 是它的首句话;endedAt 为空 = 还没结束 */
export class FirstRun {
  task: string = ''
  startedAt: string = ''
  endedAt: string = ''
}

/** 账本要的三样外部动作(由 AppStore 注入;单测换成假的) */
export interface RenameLedgerDeps {
  /** 内核的会话列表(按更新时间新的在前, 刚建的记录在第一页);没拿到回 null */
  list: () => Promise<SessionInfo[] | null>
  /** 按记录号改名;存上了回 true */
  rename: (recordId: string, title: string) => Promise<boolean>
  /** 存上了:这个线程的待补存清掉了(覆盖表里线程号那一项留着 —— 活着的本地线程靠它显示这个名字)→ 界面重算标题 */
  saved: (threadId: string) => void
}

/** 窗口两头的余量:内核记录的 createdAt 只到秒, 信封上的时刻到毫秒 */
export const RENAME_SLACK_MS: number = 1000

/** 能不能对账:有待补存 ∧ 第一个回合完整(首句话、起始时刻、结束时刻三样都有);缺任何一样 → 不对、不发、不取列表 */
export function renameReady(pending: PendingRename | null, first: FirstRun | null): boolean {
  if (pending === null || first === null) { return false }
  return first.task !== '' && first.startedAt !== '' && first.endedAt !== ''
}

/** 时刻字符串 → 毫秒;解析不出来是 NaN */
function msOf(iso: string): number {
  return Date.parse(iso)
}

/**
 * 这个线程第一个回合建的那条内核记录:恰好一条才是它;零条或多条都回 ''(不猜)。
 * 候选 = 记录号不是这个线程号 ∧ cwd 原样相同 ∧ task 与首句话整串相同(比较之前不做任何归一化)
 *      ∧ createdAt 落在 [起始时刻所在的那一秒 − 1 秒, 结束时刻 + 1 秒] 之内(两头都算;解析不出来不算)。
 * 记录是 run.started 之后内核的子进程建的, 所以落在这个窗口里。
 */
export function pickRenamedRecord(pending: PendingRename, first: FirstRun, sessions: SessionInfo[]): string {
  if (!renameReady(pending, first)) { return '' }
  const startedMs = msOf(first.startedAt)
  const endedMs = msOf(first.endedAt)
  if (!Number.isFinite(startedMs) || !Number.isFinite(endedMs)) { return '' }
  const fromMs = Math.floor(startedMs / 1000) * 1000 - RENAME_SLACK_MS
  const toMs = endedMs + RENAME_SLACK_MS
  let hit = ''
  let hits = 0
  for (let i = 0; i < sessions.length; i++) {
    const s = sessions[i]
    if (s.id === pending.threadId || s.cwd !== pending.cwd || s.task !== first.task) { continue }
    const ms = msOf(s.createdAt)
    if (!Number.isFinite(ms) || ms < fromMs || ms > toMs) { continue }
    hits += 1
    hit = s.id
  }
  return hits === 1 ? hit : ''
}

/** 第一个回合开始了:还没有就记下首句话与起始时刻;已经有 → 原样(后面的回合不覆盖第一个) */
export function noteFirstRunStarted(first: FirstRun | null, task: string, occurredAt: string): FirstRun {
  if (first !== null) { return first }
  const next = new FirstRun()
  next.task = task
  next.startedAt = occurredAt
  return next
}

/** 第一个回合结束了(完成或失败):记下结束时刻, 只记一次;没有第一个回合、或已经记过 → 原样 */
export function noteFirstRunEnded(first: FirstRun | null, occurredAt: string): FirstRun | null {
  if (first === null || first.endedAt !== '') { return first }
  const next = new FirstRun()
  next.task = first.task
  next.startedAt = first.startedAt
  next.endedAt = occurredAt
  return next
}

/** 改名的账本:覆盖表(界面上先显示的名字)+ 待补存 + 每个线程的第一个回合;对账与补存都在这里 */
export class RenameLedger {
  private overlay: Map<string, string> = new Map<string, string>()
  private pending: Map<string, PendingRename> = new Map<string, PendingRename>()
  private firstRuns: Map<string, FirstRun> = new Map<string, FirstRun>()
  private deps: RenameLedgerDeps

  constructor(deps: RenameLedgerDeps) {
    this.deps = deps
  }

  /** 覆盖表里的名字(没有 → fallback):侧栏的行、占位行、工具栏标题都走它(Windows refreshSessions 的 overlay[s.id] ?? s.title) */
  titleOf(id: string, fallback: string): string {
    const t = this.overlay.get(id)
    return t !== undefined ? t : fallback
  }

  /** 改名请求发出之前先上屏:记进覆盖表(此时还不算待补存) */
  stage(id: string, title: string): void {
    this.overlay.set(id, title)
  }

  /** 改名请求直接存上 / 别的失败:待补存删掉、覆盖表清掉(failed 的回滚由调用方做) */
  settle(id: string): void {
    this.pending.delete(id)
    this.overlay.delete(id)
  }

  /** 改名请求回了 404:记一条待补存, 覆盖表留着(时机 3:这个线程的第一个回合已经完整 → 当场对一次;不完整 → 等时机 1 / 2) */
  notFound(threadId: string, title: string, cwd: string): void {
    const rec = new PendingRename()
    rec.threadId = threadId
    rec.title = title
    rec.cwd = cwd
    this.pending.set(threadId, rec)
    void this.reconcileThread(threadId)
  }

  /** 这个线程的运行开始了:记下第一个回合 —— 每个线程都记, 不管有没有待补存的改名;后面的回合不动它 */
  runStarted(threadId: string, task: string, occurredAt: string): void {
    const cur = this.firstRuns.get(threadId)
    if (cur === undefined) { this.firstRuns.set(threadId, noteFirstRunStarted(null, task, occurredAt)) }
  }

  /** 这个线程的运行结束了(完成或失败):第一个回合记下结束时刻;它有待补存的改名 → 对一次账(时机 1) */
  runEnded(threadId: string, occurredAt: string): void {
    const cur = this.firstRuns.get(threadId)
    if (cur !== undefined) { this.firstRuns.set(threadId, noteFirstRunEnded(cur, occurredAt) as FirstRun) }
    if (!this.pending.has(threadId)) { return }
    void this.reconcileThread(threadId)
  }

  /** 每次会话列表刷新拿到结果之后(时机 2):对账, 并给出这一页里要按待补存名字显示的 记录号 → 名字(补存请求已在途) */
  titlesFor(rows: SessionInfo[]): Map<string, string> {
    const titles = new Map<string, string>()
    this.pending.forEach((rec: PendingRename, threadId: string): void => {
      const first = this.firstRuns.get(threadId)
      if (first === undefined) { return }
      const recordId = pickRenamedRecord(rec, first, rows)
      if (recordId === '') { return }
      titles.set(recordId, rec.title)
      void this.save(rec, first, rows)
    })
    return titles
  }

  /** 列表里恰好一条对得上 → 按记录号改名;存上了才清掉这条待补存 */
  private async save(record: PendingRename, first: FirstRun, rows: SessionInfo[]): Promise<void> {
    const recordId = pickRenamedRecord(record, first, rows)
    if (recordId === '') { return }
    if (!(await this.deps.rename(recordId, record.title))) { return }
    if (this.pending.get(record.threadId) !== record) {
      // 等答复的时候又改了一次:新名字那一条自己再对一次
      await this.reconcileThread(record.threadId)
      return
    }
    this.pending.delete(record.threadId)
    // 名字已经在内核那条记录上了。覆盖表里线程号那一项留着(LOC-F3v2B):活着的本地线程, 工具栏标题与占位行的名字就是从它读的 ——
    // 2026-12-19 在取证机上量到, 照 Windows 撤掉它, 标题当场退回「新会话」(Windows 那边名字留在会话行里, 撤了看不见)。
    // 不往记录号上挪:记录那一行的名字来自内核, 挪了会盖住别处后来的改名。
    this.deps.saved(record.threadId)
  }

  /** 取一次内核的列表来对(只用来对, 不替换界面上的列表), 拿这个线程此刻最新的那一条待补存去对 */
  async reconcileThread(threadId: string): Promise<void> {
    const record = this.pending.get(threadId)
    const first = this.firstRuns.get(threadId)
    if (record === undefined || !renameReady(record, first ?? null)) { return }
    const rows = await this.deps.list()
    if (rows === null) { return }
    const latest = this.pending.get(threadId)
    const latestFirst = this.firstRuns.get(threadId)
    if (latest === undefined || !renameReady(latest, latestFirst ?? null)) { return }
    await this.save(latest, latestFirst as FirstRun, rows)
  }
}
