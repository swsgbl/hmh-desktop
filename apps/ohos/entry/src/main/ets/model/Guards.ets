/**
 * DTO 守卫:服务端响应形状的运行时校验(与 tests/dto.test.ts 同构)
 * 一切外部 JSON 经守卫进入 UI,错型回退安全默认值,绝不抛异常。
 */
import { SessionInfo, StateObj, WorkspaceInfo, WorkspacesResp, FsDirResp, FsEntry, FsReadResp, SessionsResp } from './Types'

function asString(v: Object | undefined, dft: string): string {
  return typeof v === 'string' ? v : dft
}
function asNumber(v: Object | undefined, dft: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : dft
}
function asBool(v: Object | undefined, dft: boolean): boolean {
  return typeof v === 'boolean' ? v : dft
}

/** O3-10 F: 徽章点击的下一档(Windows Toolbar: ask ↔ auto 二态互切); 未知 / 异常值一律回 ask(安全侧) */
export function nextApproval(cur: string): string {
  return cur === 'ask' ? 'auto' : 'ask'
}

/** O3-10 F: POST /api/config 回包是否确认成功(Windows bridge.approvalSet → { ok: true }); 只有确认成功才翻本地 */
export function approvalAckOk(o: Record<string, Object>): boolean {
  return o['ok'] === true
}

/** FIX-15: host 连接状态的「上升沿」—— 上一次不是 ready、这一次是 ready 才重拉列表。
 *  Windows 基准 App.tsx L342-344 / L939-943: useEffect([hostState]) 在 hostState 变为 'ready' 时拉会话 / 工作区 / Provider。
 *  本平台 stopSse 不发 off, 打开会话重开 SSE 时 hostState 保持 ready 同值 → 不应重复拉; 断线(off)→重连(ready)→ 拉。
 *  与 tests/host-ready.ts 同构。 */
export const HOST_READY: string = 'ready'

export function shouldRefetchOnHost(prev: string, next: string): boolean {
  return prev !== HOST_READY && next === HOST_READY
}

/** FIX-35: 侧栏刷新结果「要不要采用」(与 tests/refresh-adopt.ts 同构)。
 *  refresh() 有 6 个触发源各自独立 async, 旧请求晚到的失败曾把「网络不可达」写回已到位的列表(FIX-33 审查出)。
 *  规则: 每次刷新领递增序号, 只有最新一次可以写 sessions / errMsg / loading;
 *  请求发出后模式(演示 ↔ 真实)变过的旧请求, 成功和失败都丢弃(FIX-14 行为保留)。 */
export function adoptRefresh(mySeq: number, curSeq: number, demoAtStart: boolean, demoNow: boolean): boolean {
  return mySeq === curSeq && demoAtStart === demoNow
}

/** FIX-35: loadMore 是「追加」, 不领新号 —— 期间没有新刷新且模式没变才追加到现有列表 */
export function adoptAppend(seqAtStart: number, curSeq: number, demoAtStart: boolean, demoNow: boolean): boolean {
  return seqAtStart === curSeq && demoAtStart === demoNow
}

/** FIX-35: loadMore / doUseWs 的失败提示 —— 期间有新刷新就丢弃(新刷新自己负责列表与提示) */
export function adoptStaleError(seqAtStart: number, curSeq: number): boolean {
  return seqAtStart === curSeq
}

/** FIX-3 B10: 审批模式 = settings.approval 优先, 顶层 approval 兜底(与 tests/approval-mode.ts 同构; 非法 → 'ask') */
export function approvalOf(o: Record<string, Object>): string {
  const rawS: Object | undefined = o['settings']
  if (typeof rawS === 'object' && rawS !== null) {
    const a = (rawS as Record<string, Object>)['approval']
    if (a === 'auto' || a === 'ask') {
      return a as string
    }
  }
  const top: Object | undefined = o['approval']
  return top === 'auto' ? 'auto' : 'ask'
}

export function guardState(v: Object | undefined): StateObj | null {
  if (typeof v !== 'object' || v === null) {
    return null
  }
  const o = v as Record<string, Object>
  let ws: WorkspaceInfo | null = null
  const rawWs = o['workspace']
  if (typeof rawWs === 'object' && rawWs !== null) {
    const w = rawWs as Record<string, Object>
    ws = {
      id: asString(w['id'], ''),
      name: asString(w['name'], ''),
      path: asString(w['path'], '')
    } as WorkspaceInfo
  }
  const bs: string[] = []
  const rawBs: Object | undefined = o['busySessions']
  if (Array.isArray(rawBs)) {
    const arr: Object[] = rawBs as Object[]
    for (const s of arr) {
      if (typeof s === 'string') {
        bs.push(s as string)
      }
    }
  }
  // server sends queue as string[] (allQueued().map(t=>t.text)); count it
  let qn = 0
  const rawQ: Object | undefined = o['queue']
  if (Array.isArray(rawQ)) {
    qn = rawQ.length
  } else if (typeof rawQ === 'number') {
    qn = rawQ as number
  }
  // v7 O3-2 B6/B11: providers 透传(只留 name/model/hasKey; apiKey 明文不进内存, Windows 同样只在主进程比对)
  // O3-8: 再透传 keyTail(providersDetail[].keyTail, 末 4 位)→ 模型服务页「密钥 ····末四」(Windows SettingsPanel L194)
  let pv: Record<string, Object>[] | undefined = undefined
  const rawPv: Object | undefined = o['providers']
  if (Array.isArray(rawPv)) {
    pv = []
    const arr = rawPv as Object[]
    for (let i = 0; i < arr.length; i++) {
      const it: Object = arr[i]
      if (typeof it !== 'object' || it === null) {
        continue
      }
      const r = it as Record<string, Object>
      const nm = asString(r['name'], '')
      if (nm === '') {
        continue
      }
      const hasKey = typeof r['hasKey'] === 'boolean' ? r['hasKey'] as boolean : (typeof r['apiKey'] === 'string' ? (r['apiKey'] as string) !== '' : false)
      const row: Record<string, Object> = {}
      row['name'] = nm
      row['model'] = asString(r['model'], '')
      row['hasKey'] = hasKey
      row['keyTail'] = asString(r['keyTail'], '')
      pv.push(row)
    }
  }
  // O3-8: providersDetail(真数据源, 带 keyTail)优先于 providers; 两者都保留给消费方
  let pvd: Record<string, Object>[] | undefined = undefined
  const rawPvd: Object | undefined = o['providersDetail']
  if (Array.isArray(rawPvd)) {
    pvd = []
    const arr2 = rawPvd as Object[]
    for (let i = 0; i < arr2.length; i++) {
      const it: Object = arr2[i]
      if (typeof it !== 'object' || it === null) {
        continue
      }
      const r = it as Record<string, Object>
      const nm = asString(r['name'], '')
      if (nm === '') {
        continue
      }
      const row: Record<string, Object> = {}
      row['name'] = nm
      row['model'] = asString(r['model'], '')
      row['hasKey'] = asBool(r['hasKey'], false)
      row['keyTail'] = asString(r['keyTail'], '')
      row['baseUrl'] = asString(r['baseUrl'], '')
      pvd.push(row)
    }
  }
  return {
    model: asString(o['model'], ''),
    chatProvider: asString(o['chatProvider'], ''),
    home: asString(o['home'], ''),
    locale: asString(o['locale'], ''),
    busy: asBool(o['busy'], false),
    busySessions: bs,
    approvalPending: asBool(o['approvalPending'], false),
    queue: qn,
    activeSessionId: asString(o['activeSessionId'], ''),
    activeThreadCwd: asString(o['activeThreadCwd'], ''),
    exposure: asString(o['exposure'], ''),
    workspace: ws,
    daemonVersion: asString(o['daemonVersion'], ''),
    providers: pv,
    providersDetail: pvd,
    approval: approvalOf(o)
  } as StateObj
}

export function guardSessionInfo(v: Object | undefined): SessionInfo | null {
  if (typeof v !== 'object' || v === null) {
    return null
  }
  const o = v as Record<string, Object>
  const id = asString(o['id'], '')
  if (id === '') {
    return null
  }
  return {
    id: id,
    title: asString(o['title'], '(untitled)'),
    task: asString(o['task'], ''),
    outcome: asString(o['outcome'], ''),
    turns: asNumber(o['turns'], 0),
    toolUses: asNumber(o['toolUses'], 0),
    time: asString(o['time'], ''),
    cwd: asString(o['cwd'], ''),
    branch: asString(o['branch'], ''),
    createdAt: asString(o['createdAt'], ''),
    updatedAt: asString(o['updatedAt'], '')
  } as SessionInfo
}

export function guardSessionsResp(v: Object | undefined): SessionsResp {
  const empty: SessionsResp = { sessions: [], nextCursor: '', workspace: '' } as SessionsResp
  if (typeof v !== 'object' || v === null) {
    return empty
  }
  const o = v as Record<string, Object>
  const rawList = o['sessions'] as Object[]
  if (!Array.isArray(rawList)) {
    return empty
  }
  const out: SessionInfo[] = []
  for (const item of rawList) {
    const s = guardSessionInfo(item as Object)
    if (s !== null) {
      out.push(s)
    }
  }
  return {
    sessions: out,
    nextCursor: asString(o['nextCursor'], ''),
    workspace: asString(o['workspace'], '')
  } as SessionsResp
}

export function guardWorkspacesResp(v: Object | undefined): WorkspacesResp {
  const empty: WorkspacesResp = { current: '', items: [] } as WorkspacesResp
  if (typeof v !== 'object' || v === null) {
    return empty
  }
  const o = v as Record<string, Object>
  const rawList = o['items'] as Object[]
  const items: WorkspaceInfo[] = []
  if (Array.isArray(rawList)) {
    for (const item of rawList) {
      if (typeof item === 'object' && item !== null) {
        const w = item as Record<string, Object>
        items.push({
          id: asString(w['id'], ''),
          name: asString(w['name'], ''),
          path: asString(w['path'], '')
        } as WorkspaceInfo)
      }
    }
  }
  return { current: asString(o['current'], ''), items: items } as WorkspacesResp
}

export function guardFsDir(v: Object | undefined): FsDirResp | null {
  if (typeof v !== 'object' || v === null) {
    return null
  }
  const o = v as Record<string, Object>
  const dirs: FsEntry[] = []
  const files: FsEntry[] = []
  const rawDirs = o['dirs'] as Object[]
  if (Array.isArray(rawDirs)) {
    for (const d of rawDirs) {
      if (typeof d === 'object' && d !== null) {
        const r = d as Record<string, Object>
        dirs.push({ name: asString(r['name'], ''), path: asString(r['path'], '') } as FsEntry)
      }
    }
  }
  const rawFiles = o['files'] as Object[]
  if (Array.isArray(rawFiles)) {
    for (const f of rawFiles) {
      if (typeof f === 'object' && f !== null) {
        const r = f as Record<string, Object>
        files.push({ name: asString(r['name'], ''), path: asString(r['path'], '') } as FsEntry)
      }
    }
  }
  const segments: FsSegmentLite[] = []
  const rawSegs = o['segments'] as Object[]
  if (Array.isArray(rawSegs)) {
    for (const s of rawSegs) {
      if (typeof s === 'object' && s !== null) {
        const r = s as Record<string, Object>
        segments.push({ name: asString(r['name'], ''), path: asString(r['path'], '') } as FsSegmentLite)
      }
    }
  }
  const resp: FsDirResp = {
    path: asString(o['path'], ''),
    segments: segments as object[],
    parent: asString(o['parent'], ''),
    dirs: dirs
  } as FsDirResp
  if (files.length > 0) {
    resp.files = files
  }
  return resp
}

interface FsSegmentLite {
  name: string
  path: string
}

export function guardFsRead(v: Object | undefined): FsReadResp | null {
  if (typeof v !== 'object' || v === null) {
    return null
  }
  const o = v as Record<string, Object>
  const resp: FsReadResp = {
    path: asString(o['path'], ''),
    rel: asString(o['rel'], ''),
    size: asNumber(o['size'], 0),
    binary: asBool(o['binary'], false)
  } as FsReadResp
  if (typeof o['text'] === 'string') {
    resp.text = o['text'] as string
  }
  if (o['truncated'] === true) {
    resp.truncated = true
  }
  return resp
}
