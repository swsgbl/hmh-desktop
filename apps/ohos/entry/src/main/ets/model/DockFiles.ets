/**
 * v7 O3-4 检查器纯逻辑 ArkTS 版(与 tests/dock-files.ts 同构, 严格模式)
 * 基准: Windows Inspector.tsx L17-28(DOCK_TABS)· L150-196(FilesPane)· App.tsx L501-512(addWorkspace name)
 * 响应守卫复用 Guards.ets 的 guardWorkspacesResp / guardFsDir / guardFsRead。
 */
import { FsDirResp, FsEntry, WorkspaceInfo } from './Types'

/** 页签定义(图标 → I18n 键) */
export class DockTabDef {
  icon: string = ''
  labelKey: string = ''
  filled: boolean = false
}

export function dockTabs(): DockTabDef[] {
  const list: DockTabDef[] = []
  const rows: string[][] = [
    ['gauge', 'dock.overview', '0'],
    ['folder-open', 'dock.files', '1'],
    ['file-diff', 'dock.tabDiff', '0'],
    ['flask-conical', 'dock.tabEvidence', '0'],
    ['scroll-text', 'dock.tabLogs', '0'],
    ['smartphone', 'dock.tabRemote', '0'],
    ['git-fork', 'dock.tabRepo', '0']
  ]
  for (let i = 0; i < rows.length; i++) {
    const d = new DockTabDef()
    d.icon = rows[i][0]
    d.labelKey = rows[i][1]
    d.filled = rows[i][2] === '1'
    list.push(d)
  }
  return list
}

/** 工作区名 = 路径末段(Windows App.tsx L504) */
/** POL2(2027-01-01): 工作区菜单里路径一栏显示什么。放得下(≤ max 个字符)就显示整个路径; 放不下就只显示「所在位置」—— 去掉最后一级目录
 *  (那一行左边已经写着名字了)的上级路径的结尾, 开头一个省略号, 总共不超过 max 个字符:
 *  '/data/local/home/demo-ws' → '…/local/home'; '/data/service/…/Documents/demo-picked' → '…/Documents'; 'C:/demo' → 'C:/demo'。
 *  在分隔符处断开(整级目录), 不从目录名中间断; 只有一级目录就超过上限时才按字符硬截。
 *  截断放在文字这一层而不是交给省略号: 省略号砍的是结尾, 一列工作区的路径开头都一样, 砍掉结尾就分不出来。2027-01-01 真机实测
 *  (264 宽的菜单里这一栏最宽 88px、12px 字号约 6px 一个字符; 按 28 个字符截过一次, 仍被省略号再砍一刀) —— 给 13 个字符。 */
export function whereOfPath(p: string, max: number = 13): string {
  if (p.length <= max) {
    return p
  }
  const cut = p.lastIndexOf('/')
  const parent: string = cut > 0 ? p.slice(0, cut) : p
  if (parent.length + 1 <= max) {
    return '…' + parent
  }
  // 从某个分隔符开始、放得下的最长一段(整级目录); 开头那个分隔符(索引 0)不算 —— 从它开始的整条放不下才走到这里
  for (let i = 1; i < parent.length; i++) {
    if (parent.charCodeAt(i) === 47 && parent.length - i <= max - 1) {
      return '…' + parent.slice(i)
    }
  }
  return '…' + parent.slice(parent.length - (max - 1))
}

export function wsNameOf(path: string): string {
  const segs = path.split(/[\\/]/).filter(Boolean)
  return segs.length > 0 ? segs[segs.length - 1] : path
}

/** 绝对路径判定 */
export function isAbsPath(p: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(p) || p.startsWith('/') || p.startsWith('\\\\')
}

/** 路径上级(根的上级 = '') */
export function parentOf(path: string): string {
  const sep = path.includes('\\') && !path.includes('/') ? '\\' : '/'
  const body = path.split(sep).filter(Boolean)
  if (body.length === 0) {
    return ''
  }
  const isWinDrive = /^[A-Za-z]:$/.test(body[0])
  if (body.length === 1) {
    return isWinDrive ? '' : sep
  }
  if (body.length === 2 && isWinDrive) {
    return body[0] + sep
  }
  const parent = body.slice(0, -1).join(sep)
  return sep === '/' && path.startsWith('/') ? '/' + parent : parent
}

/** /api/fs 查询串(Windows electron/main/index.ts L1118: 总是 files=1 = 列文件; 空 path = 盘符根) */
export function fsQuery(path: string): string {
  return path === '' ? '/api/fs?files=1' : '/api/fs?files=1&path=' + encodeURIComponent(path)
}

/** /api/fs/read 查询串 */
export function fsReadQuery(path: string): string {
  return '/api/fs/read?path=' + encodeURIComponent(path)
}

/** 目录在前文件在后 */
export function fsRows(data: FsDirResp | null): FsEntry[] {
  const out: FsEntry[] = []
  if (data === null) {
    return out
  }
  const dirs = Array.isArray(data.dirs) ? data.dirs : []
  for (let i = 0; i < dirs.length; i++) {
    out.push(dirs[i])
  }
  const files = Array.isArray(data.files) ? data.files : []
  for (let i = 0; i < files.length; i++) {
    out.push(files[i])
  }
  return out
}

/** 空目录判定 */
export function fsIsEmpty(data: FsDirResp | null): boolean {
  return data !== null && fsRows(data).length === 0
}

/** 列表空态 key: '' = 有内容 */
export function fsEmptyKey(data: FsDirResp | null, hostReady: boolean): string {
  if (data === null) {
    return hostReady ? 'dock.loading' : 'dock.hostNotConnected'
  }
  return fsIsEmpty(data) ? 'dock.emptyDir' : ''
}

/** 预览组标题 */
export function previewHead(name: string, suffix: string): string {
  return name + suffix
}

/** 当前工作区名(未知 id 原样, Windows PopupButton value) */
export function wsCurrentName(current: string, items: WorkspaceInfo[]): string {
  const src = Array.isArray(items) ? items : []
  for (let i = 0; i < src.length; i++) {
    if (src[i].id === current) {
      return src[i].name
    }
  }
  return current
}

/** 当前工作区是否真的换了(LOC-3F): AppStorage 同值重写也会触发 @Watch, 且 Sidebar / FilesPane 的
 *  refreshWs 每次刷新都写 wsCurrent —— 只有 id 变了才让文件页回到新工作区根, 同值 / 空串不变时保留
 *  用户正在浏览的目录(Windows 只在 useWorkspace / switchWorkspace 成功后 setFsData(null))。 */
export function wsSwitched(prevId: string, nextId: string): boolean {
  return prevId !== nextId
}
