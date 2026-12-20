/**
 * v7 O3-5 检查器纯逻辑 ArkTS 版(与 tests/dock-biz.ts 同构, 严格模式)
 * 基准: Windows Inspector.tsx L198-309(DiffPane / EvidencePane / RemotePane)· L100-101(num / sub)
 *       routes/sessions.ts L82(GET /api/diff?sessionId=)· routes/remote.ts L70(GET /api/remote-info)
 * 注: POST /api/tunnel/toggle(remote.ts L113)仅 loopback+lan 可调, 深开鸿以 HTTP 连内核时不打此路由(会 403 / 改全局 config);
 *     远程页签「up」= 内核在线(连得上即服务在跑), 按钮只刷新 + toast(对照表 D-4 平台差异)。
 */
import { DiffEntry, DiffResp, RemoteInfo } from './Types'

/** Windows App.tsx L925-929: GET /api/diff?sessionId=<sid>(无 sid → 内核 wsRoot()) */
export function diffQuery(sessionId: string): string {
  return sessionId === '' ? '/api/diff' : '/api/diff?sessionId=' + encodeURIComponent(sessionId)
}

/** /api/diff 响应守卫: 错型回退安全默认, 绝不抛异常; 非对象 → null */
export function parseDiff(v: Object | undefined): DiffResp | null {
  if (v === null || v === undefined || typeof v !== 'object') {
    return null
  }
  const o = v as Record<string, Object>
  const r: DiffResp = { git: false, cwd: '', changed: [], stat: '' } as DiffResp
  r.git = o['git'] === true
  r.cwd = typeof o['cwd'] === 'string' ? o['cwd'] as string : ''
  r.stat = typeof o['stat'] === 'string' ? o['stat'] as string : ''
  const raw = o['changed']
  if (Array.isArray(raw)) {
    for (let i = 0; i < raw.length; i++) {
      const c: Object | undefined = raw[i]
      if (c === undefined || c === null || typeof c !== 'object') {
        continue
      }
      const co = c as Record<string, Object>
      const e: DiffEntry = { state: '', path: '' } as DiffEntry
      e.state = typeof co['state'] === 'string' ? co['state'] as string : ''
      e.path = typeof co['path'] === 'string' ? co['path'] as string : ''
      r.changed.push(e)
    }
  }
  return r
}

/** /api/remote-info 响应守卫: lanIp 字符串 + port 有限数才通过, 否则 null */
export function parseRemoteInfo(v: Object | undefined): RemoteInfo | null {
  if (typeof v !== 'object' || v === null || v === undefined) {
    return null
  }
  const o = v as Record<string, Object>
  const lanIp = o['lanIp']
  const port = o['port']
  if (typeof lanIp !== 'string' || typeof port !== 'number' || !Number.isFinite(port as number)) {
    return null
  }
  const r: RemoteInfo = { lanIp: lanIp as string, port: port as number, exposure: '', token: '' } as RemoteInfo
  r.exposure = typeof o['exposure'] === 'string' ? o['exposure'] as string : ''
  r.token = typeof o['token'] === 'string' ? o['token'] as string : ''
  return r
}

/** Inspector.tsx L210-212: 含 D → del; 含 A 或 ? → add; 否则 mod */
export function diffKind(state: string): string {
  if (state.includes('D')) {
    return 'del'
  }
  if (state.includes('A') || state.includes('?')) {
    return 'add'
  }
  return 'mod'
}

/** 状态字母: 空 → 'M'(Windows `c.state || 'M'`) */
export function diffLetter(state: string): string {
  return state === '' ? 'M' : state
}

/** Inspector.tsx L92(i18n 函数式词条): `非 git 工作区(cwd)` / `cwd(git 变更 n 项,只读)` */
export function notGitText(tpl: string, cwd: string): string {
  return tpl.replace('{c}', cwd)
}

export function gitChangesText(tpl: string, cwd: string, n: number): string {
  return tpl.replace('{c}', cwd).replace('{n}', n.toString())
}

/** Inspector.tsx L100 num(): 只有 typeof number && isFinite 才显示, 否则「无数据」(不假填 0) */
export function evidenceNum(v: Object | undefined, noData: string): string {
  if (typeof v === 'number' && Number.isFinite(v as number)) {
    return (v as number).toString()
  }
  return noData
}

/** Inspector.tsx L101 sub(): 沿路径取嵌套字段, 任一层非对象 → undefined */
export function pickCog(o: Object | undefined | null, path: string[]): Object | undefined {
  let cur: Object | undefined = (o === null || o === undefined) ? undefined : o
  for (let i = 0; i < path.length; i++) {
    if (typeof cur !== 'object' || cur === null || cur === undefined) {
      return undefined
    }
    cur = (cur as Record<string, Object>)[path[i]]
  }
  return cur
}

/** Inspector.tsx L277: 仅 up 时拼 `http://${lanIp || '127.0.0.1'}:${port}` */
export function remoteUrl(lanIp: string, port: number, up: boolean): string {
  if (!up) {
    return ''
  }
  return `http://${lanIp === '' ? '127.0.0.1' : lanIp}:${port.toString()}`
}

/** i18n remoteRunning: `运行中(vX)` / `运行中` */
export function remoteRunningText(runningTpl: string, runningVTpl: string, version: string): string {
  return version !== '' ? runningVTpl.replace('{v}', version) : runningTpl
}

/** LogsPane L265: 会话 id 前 10 位 */
export function logsSid(sessionId: string): string {
  return sessionId === '' ? '' : sessionId.slice(0, 10)
}
