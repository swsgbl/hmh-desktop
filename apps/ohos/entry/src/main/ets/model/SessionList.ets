/**
 * 会话列表视图模型 ArkTS 版(与 tests/session-list.ts 同构)
 * 分组/收藏置顶/状态过滤/折叠。pin 与折叠为客户端本地偏好(preferences)。
 */
import { SessionInfo } from './Types'
import { formatLocalTime } from './LocalTime'

export type StatusFilter = 'all' | 'running' | 'done' | 'failed'

export class SessionRow {
  id: string = ''
  title: string = ''
  task: string = ''
  outcome: string = ''
  workspace: string = ''
  running: boolean = false
  turns: number = 0
  toolUses: number = 0
  pinned: boolean = false
  updatedAt: string = ''
}

/** LOC-3 缺陷 3: 分组 ForEach 键 = 工作区 + 各行(id/标题/时间)。ArkUI 同键不重跑 itemGen(内层行 ForEach 永不重算),
 *  Windows React 每次列表刷新都重渲; 键随内容变 → 重命名/时间变化时行重建。 */
export function groupKey(g: SessionGroup): string {
  const parts: string[] = []
  for (let i = 0; i < g.rows.length; i++) {
    const r = g.rows[i]
    parts.push(r.id + ':' + r.title + ':' + r.updatedAt)
  }
  return g.workspace + '|' + parts.join(';')
}

export class SessionGroup {
  workspace: string = ''
  collapsed: boolean = false
  rows: SessionRow[] = []
}

export function applyFilter(rows: SessionRow[], f: StatusFilter): SessionRow[] {
  if (f === 'all') {
    return rows
  }
  const out: SessionRow[] = []
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    if (f === 'running' && r.running) {
      out.push(r)
    } else if (f === 'done' && !r.running && r.outcome !== 'error') {
      out.push(r)
    } else if (f === 'failed' && !r.running && r.outcome === 'error') {
      out.push(r)
    }
  }
  return out
}

/** 组名 = cwd 末段(Windows App.tsx L959 split(/[\\/]).filter(Boolean).pop());'' → 调用方给 noWs 文案。 */
export function wsGroupName(ws: string): string {
  if (ws === '') {
    return ''
  }
  const parts = ws.split(/[\\/]/).filter((p: string): boolean => p !== '')
  return parts.length > 0 ? parts[parts.length - 1] : ws
}

/** 会话行右侧时间 YYYY-MM-DD HH:MM, 本机时区(LOC-F3a = Windows Sidebar.tsx L249 formatLocalTime; 此前直接截 ISO 前 16 位, 显示的是 UTC)。 */
export function rowTime(updatedAt: string): string {
  return formatLocalTime(updatedAt)
}

/** 组内:pin 置顶 + updatedAt 降序;组间:当前工作区组置顶(Windows App.tsx L962-967), 其余按组内最新 updatedAt。 */
export function groupByWorkspace(rows: SessionRow[], collapsed: Set<string>, currentWs: string = ''): SessionGroup[] {
  const byWs = new Map<string, SessionRow[]>()
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    const key = r.workspace
    if (!byWs.has(key)) {
      byWs.set(key, [])
    }
    (byWs.get(key) as SessionRow[]).push(r)
  }
  const groups: SessionGroup[] = []
  const keys = Array.from(byWs.keys())
  for (let k = 0; k < keys.length; k++) {
    const ws = keys[k]
    const list = (byWs.get(ws) as SessionRow[]).slice()
    list.sort((a: SessionRow, b: SessionRow): number => {
      if (a.pinned !== b.pinned) {
        return a.pinned ? -1 : 1
      }
      if (a.updatedAt === b.updatedAt) {
        return 0
      }
      return a.updatedAt > b.updatedAt ? -1 : 1
    })
    const g = new SessionGroup()
    g.workspace = ws
    g.collapsed = collapsed.has(ws)
    g.rows = list
    groups.push(g)
  }
  groups.sort((a: SessionGroup, b: SessionGroup): number => {
    // Windows 基准 App.tsx L962-967: 当前工作区组(cwd === current.path)置顶, 其余按组内最新 updatedAt 降序
    const ca = a.workspace === currentWs ? 1 : 0
    const cb = b.workspace === currentWs ? 1 : 0
    if (ca !== cb) {
      return cb - ca
    }
    const ta = a.rows.length > 0 ? a.rows[0].updatedAt : ''
    const tb = b.rows.length > 0 ? b.rows[0].updatedAt : ''
    if (ta === tb) {
      return 0
    }
    return ta > tb ? -1 : 1
  })
  return groups
}

/** FIX-7(Windows App.tsx L547): 新建会话本地占位 id = 'web-' + Date.now().toString(36) */
export function newLocalSessionId(nowMs: number): string {
  return 'web-' + nowMs.toString(36)
}

/** FIX-7(Windows App.tsx L546-556 newSession): 本地占位行——当前 activeId 以 'web-' 开头且不在服务端列表 → 列表最前面插一行「新会话」
 *  (cwd = 当前工作区路径, 时间 = 现在); 服务端刷新整表替换后占位自然消失(与 Windows refreshSessions(null) 同)。 */
export function withLocalPlaceholder(rows: SessionRow[], activeId: string, title: string, cwd: string, nowIso: string): SessionRow[] {
  if (!activeId.startsWith('web-')) { return rows }
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].id === activeId) { return rows }   // 服务端已有同 id → 不是占位
  }
  const r = new SessionRow()
  r.id = activeId
  r.title = title
  r.workspace = cwd
  r.updatedAt = nowIso
  const out: SessionRow[] = [r]
  for (let i = 0; i < rows.length; i++) { out.push(rows[i]) }
  return out
}

/** LOC-3I(Windows App.tsx L538-540 newSession): 新建会话时把「新会话」行**插进会话状态数组**——
 *  id / 标题「新会话」/ task 空 / outcome 空 / turns 0 / toolUses 0 / updatedAt = 现在 / cwd = 当前工作区路径。
 *  深开鸿版此前只有 withLocalPlaceholder 的渲染期合成行(随 activeId 走): 发完消息切到别的会话后,
 *  activeId 一换这行就没了, 而服务端那次 refresh() 拉回的列表里还没有它 → 整行从侧栏消失, 冷启动才回来。
 *  插进 this.sessions 后切走也一直在; 下一次整表刷新被服务端那一行自然取代。已有同 id → 原样返回同一引用(不重复)。 */
export function withNewSessionRow(rows: SessionInfo[], id: string, title: string, cwd: string, nowIso: string): SessionInfo[] {
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].id === id) { return rows }
  }
  const r: SessionInfo = {
    id: id, title: title, task: '', outcome: '', turns: 0, toolUses: 0, time: '', cwd: cwd, branch: '',
    createdAt: nowIso, updatedAt: nowIso
  } as SessionInfo
  const out: SessionInfo[] = [r]
  for (let i = 0; i < rows.length; i++) { out.push(rows[i]) }
  return out
}


/** LOC-F3v(Windows App.tsx commitRename 的先上屏 / 回滚): 把某一行(按 id)的名字换成 title, 其余原样;没有这一行 → 原样返回同一个引用 */
export function withSessionTitle(rows: SessionInfo[], id: string, title: string): SessionInfo[] {
  const at = rows.findIndex((r) => r.id === id)
  if (at < 0) { return rows }
  const s = rows[at]
  const n: SessionInfo = {
    id: s.id, title: title, task: s.task, outcome: s.outcome, turns: s.turns, toolUses: s.toolUses, time: s.time,
    cwd: s.cwd, branch: s.branch, createdAt: s.createdAt, updatedAt: s.updatedAt
  } as SessionInfo
  const out: SessionInfo[] = rows.slice()
  out[at] = n
  return out
}

/** LOC-F3v2(Windows rename-reconcile.ts 的 listedTitle): 会话列表到了之后, 对上了待补存改名的那几行先按待补存的名字显示(补存请求已在途);
 *  没对上的行原样是同一个引用;titles 为空 → 原样返回同一个数组 */
export function withRenameTitles(rows: SessionInfo[], titles: Map<string, string>): SessionInfo[] {
  let out: SessionInfo[] = rows
  titles.forEach((title: string, id: string): void => {
    out = withSessionTitle(out, id, title)
  })
  return out
}

/** FIX-21(Windows App.tsx L549 newSession + L1181 sessionCount={sessions.length}): 检查器「会话数」= 侧栏实际显示的行数
 *  = 服务端列表 + 当前本地占位行(有就 +1)。Windows 把占位会话直接插进 sessions,所以两个数永远相同;
 *  深开鸿的占位行是渲染期合成的,这里按同一规则数出来。isLocal = activeId 以 'web-' 开头且不在列表里。 */
export function sessCount(serverLen: number, activeId: string, ids: string[]): number {
  const base = serverLen > 0 ? serverLen : 0
  if (!activeId.startsWith('web-')) { return base }
  for (let i = 0; i < ids.length; i++) {
    if (ids[i] === activeId) { return base }
  }
  return base + 1
}

/** FIX-21: 是否存在本地占位行(与 withLocalPlaceholder 同一判定) */
export function hasLocalPlaceholder(activeId: string, ids: string[]): boolean {
  return activeId.startsWith('web-') && sessCount(0, activeId, ids) === 1
}

export function toggleGroup(collapsed: Set<string>, ws: string): Set<string> {
  const n = new Set<string>(collapsed)
  if (n.has(ws)) {
    n.delete(ws)
  } else {
    n.add(ws)
  }
  return n
}

export function wsGroupLabel(noWsTpl: string, unitTpl: string, ws: string, n: number): string {
  const name = ws === '' ? noWsTpl : ws
  return `${name} · ${unitTpl.replace('{n}', n.toString())}`
}

/** v7 O3-3: 工作区菜单项(Windows App.tsx wsEntries L608-619; 工具栏 ▾ 与侧栏共用)。
 *  顺序: label「选择工作区」/ 每工作区(name, icon folder-open|folder, checked=当前, meta=path) / separator / 添加工作区…(plus)
 *  POL3: 工作区行带行尾「移除」叉(removeAria 非空; 网页版 .wsx 同款) —— 当前工作区那行照画但禁用(removeOff: 内核拒删当前工作区) */
export interface WsMenuEntry {
  kind: 'label' | 'item' | 'separator'
  id: string
  label: string
  icon: string
  checked: boolean
  meta: string
  removeAria: string
  removeOff: boolean
}

export interface WsMenuWs { id: string; name: string; path: string }

/** removeTpl = 「移除工作区 {n}」这条无障碍文字的模板, offTpl = 当前工作区那行的说明; 两个都空 = 这个菜单不放「移除」叉 */
export function wsMenuEntries(items: WsMenuWs[], current: string, pickLabel: string, addLabel: string,
  removeTpl: string = '', removeOffTpl: string = ''): WsMenuEntry[] {
  const list: WsMenuEntry[] = []
  list.push({ kind: 'label', id: 'head', label: pickLabel, icon: '', checked: false, meta: '', removeAria: '', removeOff: false })
  const arr = Array.isArray(items) ? items : []
  for (let i = 0; i < arr.length; i++) {
    const w = arr[i]
    const cur = w.id === current
    list.push({
      kind: 'item', id: 'ws:' + w.id, label: w.name, icon: cur ? 'folder-open' : 'folder', checked: cur, meta: w.path,
      removeAria: removeTpl === '' ? '' : (cur ? removeOffTpl : removeTpl.replace('{n}', w.name)), removeOff: removeTpl !== '' && cur,
    })
  }
  list.push({ kind: 'separator', id: 'sep', label: '', icon: '', checked: false, meta: '', removeAria: '', removeOff: false })
  list.push({ kind: 'item', id: 'add', label: addLabel, icon: 'plus', checked: false, meta: '', removeAria: '', removeOff: false })
  return list
}

/** POL3: 内核拒删工作区的两条原文 → 词条键; 别的错误原样返回空串(调用方按通用错误处理) */
export function wsRemoveErrorKey(msg: string): string {
  const m = msg.toLowerCase()
  if (m.indexOf('active workspace') >= 0) {
    return 'dock.wsRemoveActive'
  }
  if (m.indexOf('at least one workspace') >= 0) {
    return 'dock.wsRemoveLast'
  }
  return ''
}
