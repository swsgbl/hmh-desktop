/**
 * v7 LOC-3 D-14(Windows App.tsx L590-607 addWorkspaceBrowse / L815-828 pickFolderAsWorkspace / L1207-1211 browse / L800-812 uploadFiles):
 *   bridge.pickDirectory(title) → 系统目录选择器 → 绝对路径 → workspaceAdd(name, path)
 *   深开鸿: DocumentViewPicker(selectMode FOLDER) 返回的是选择器 URI(file://docs/storage/Users/currentUser/<X>),
 *   内核与本应用同机(本机模式)时把 URI 换算成 hmdfs 真实路径(/data/service/el2/100/hmdfs/account/files/Docs/<X>)后内核认得。
 *   远程模式(内核在电脑上): 设备路径对内核无意义 → 保留说明 Toast(对照表 D-14 原文)。
 *
 * 纯函数 pickerUriToPath / isLocalKernelUrl / uploadPathsOf 与 tests/pick-dir.ts 同构(单测锁定)。
 * 实测对照(2026-12-09, KaihongOS 6.1.1.17 虚拟机):
 *   file://docs/storage/Users/currentUser/Documents  ↔ /data/service/el2/100/hmdfs/account/files/Docs/Documents
 */
import { picker } from '@kit.CoreFileKit'
import { AppStore } from './AppStore'
import { toast } from '../components/Toast'
import { WinEnv } from './WinEnv'
import { wsNameOf } from './DockFiles'
import { hilog } from '@kit.PerformanceAnalysisKit'

export { wsNameOf }

const TAG = 'HMH-PICKDIR'

/** 选择器 URI 前缀(用户文件区根, 2026-12-09 实测) */
const URI_PREFIX: string = 'file://docs/storage/Users/currentUser/'

/** hmdfs 用户文件区真实根(内核 root 身份可直接读写) */
const REAL_PREFIX: string = '/data/service/el2/100/hmdfs/account/files/Docs/'

/** 选择器 URI → 真实路径; 不是用户文件区 URI 返回 ''(不可换算) */
export function pickerUriToPath(uri: string): string {
  if (typeof uri !== 'string' || uri === '') {
    return ''
  }
  let u = ''
  try {
    u = decodeURIComponent(uri)
  } catch (e) {
    u = uri
  }
  if (!u.startsWith(URI_PREFIX)) {
    return ''
  }
  const rel = u.slice(URI_PREFIX.length).replace(/^\/+/, '').replace(/\/+$/, '')
  return rel === '' ? REAL_PREFIX.replace(/\/$/, '') : REAL_PREFIX + rel
}

/** 本机模式 = 内核地址的 host 是回环(应用与内核在同一台设备) */
export function isLocalKernelUrl(baseUrl: string): string {
  if (typeof baseUrl !== 'string' || baseUrl === '') {
    return ''
  }
  const m = /^[a-z]+:\/\/([^/?#]+)/i.exec(baseUrl)
  if (m === null) {
    return ''
  }
  const host = m[1].split(':')[0].toLowerCase()
  return host === '127.0.0.1' || host === 'localhost' || host === '[::1]' || host === '::1' ? host : ''
}

/** Windows uploadFiles L807: 附件 rel = 路径末段; 去重, 最多 10 条 */
export function uploadPathsOf(prev: string[], paths: string[]): string[] {
  const next: string[] = []
  for (let i = 0; i < prev.length; i++) {
    if (!next.includes(prev[i])) {
      next.push(prev[i])
    }
  }
  for (let i = 0; i < paths.length; i++) {
    if (!next.includes(paths[i])) {
      next.push(paths[i])
    }
  }
  return next.slice(0, 10)
}

/** 发提示条: 走 components/Toast, 种类与 Windows toast({ text, kind }) 相同(LOC-F3s 前走旧信号, 一律按 info 渲染) */
function notice(text: string, kind: string = 'info'): void {
  toast(text, kind)
}

/** 选目录并换算成真实路径; 取消 / 不可换算 / 选择器不可用 → ''(调用方静默返回, Windows canceled 同) */
export async function pickDirectoryPath(): Promise<string> {
  const ctx = WinEnv.ctx
  if (ctx === null) {
    return ''
  }
  try {
    const docPicker = new picker.DocumentViewPicker(ctx)
    const uris = await docPicker.select({
      selectMode: picker.DocumentSelectMode.FOLDER,
      maxSelectNumber: 1,
    } as picker.DocumentSelectOptions)
    hilog.info(0, TAG, 'folder picker returned %{public}d uris', Array.isArray(uris) ? uris.length : -1)
    if (!Array.isArray(uris) || uris.length === 0 || typeof uris[0] !== 'string' || uris[0] === '') {
      return ''   // 用户取消: 静默
    }
    hilog.info(0, TAG, 'folder uri=%{public}s', uris[0])
    const p = pickerUriToPath(uris[0])
    if (p === '') {
      hilog.warn(0, TAG, 'uri not convertible: %{public}s', uris[0])
      notice('此目录不在用户文件区, 无法换算成本机路径:' + decodeURIComponent(uris[0]), 'error')
    }
    return p
  } catch (e) {
    hilog.error(0, TAG, 'folder picker threw %{public}s', JSON.stringify(e))
    return ''
  }
}

/** Windows bridge.pickFiles: 多选文件 → 真实路径数组(本机模式); 取消 → [] */
export async function pickFilePaths(): Promise<string[]> {
  const ctx = WinEnv.ctx
  if (ctx === null) {
    return []
  }
  try {
    const docPicker = new picker.DocumentViewPicker(ctx)
    const uris = await docPicker.select({
      maxSelectNumber: 10,
    } as picker.DocumentSelectOptions)
    hilog.info(0, TAG, 'file picker returned %{public}d uris', Array.isArray(uris) ? uris.length : -1)
    if (!Array.isArray(uris)) {
      return []
    }
    const out: string[] = []
    for (let i = 0; i < uris.length; i++) {
      const p = pickerUriToPath(uris[i])
      if (p !== '') {
        out.push(p)
      }
    }
    return out
  } catch (e) {
    hilog.error(0, TAG, 'file picker threw %{public}s', JSON.stringify(e))
    return []
  }
}

export interface WsAddOutcome {
  ok: boolean
  /** 成功时 = 命中的工作区 id(切换用) */
  id: string
  /** 失败时 = 错误文案(Windows wsAddFailed(e) 的 e) */
  error: string
}

/** Windows bridge.workspaceAdd(name, path) + workspaces(): 添加后刷新并按路径找回该工作区 */
export async function addWorkspaceByPath(store: AppStore, path: string): Promise<WsAddOutcome> {
  const r: WsAddOutcome = { ok: false, id: '', error: '' }
  const req = new WsAddReq()
  req.path = path
  req.name = wsNameOf(path)
  try {
    const resp = await store.api().postJson<Object>('/api/workspaces', req)
    const o = resp as Record<string, Object>
    if (o['ok'] !== true) {
      r.error = typeof o['error'] === 'string' ? o['error'] as string : 'unknown'
      return r
    }
  } catch (e) {
    r.error = (e as Error).message
    return r
  }
  r.ok = true
  try {
    const list = await store.api().getJson<Object>('/api/workspaces')
    const lo = list as Record<string, Object>
    const items = lo['items']
    if (Array.isArray(items)) {
      const lower = path.toLowerCase()
      for (let i = 0; i < items.length; i++) {
        const it = items[i] as Record<string, Object>
        if (typeof it['path'] === 'string' && (it['path'] as string).toLowerCase() === lower) {
          r.id = typeof it['id'] === 'string' ? it['id'] as string : ''
          break
        }
      }
    }
  } catch (e) {
    hilog.warn(0, TAG, 'workspaces refresh failed %{public}s', (e as Error).message)
  }
  return r
}

/** WsAddReq 在 FilesPane.ets 内部定义; 这里复刻同形请求体(字段 path / name 与内核 POST /api/workspaces 一致) */
export class WsAddReq {
  path: string = ''
  name: string = ''
}
