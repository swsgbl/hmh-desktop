/**
 * v7 O3-7 命令面板 / 快捷键 / Esc 层栈 纯逻辑(与 ArkTS 零依赖, 同构 model/Cmdk.ets)。
 * 基准: Windows components/CommandPalette.tsx L30-129(过滤/分组/环绕移动) · App.tsx L945-953(命令表) ·
 *       ui/layers.ts L11-31(层栈: 后开先关) · App.tsx L705-741(全局快捷键表) · i18n.ts L446-462(快捷键 12 条)
 *       Sidebar.tsx L103-123(列表键盘导航)。
 */
export type CmdGroup = 'session' | 'view' | 'inspector'
export interface Cmd { id: string; group: CmdGroup; label: string; icon: string; shortcut: string }
export interface CmdSection { group: CmdGroup; title: string; items: Cmd[] }

export const DOCK_TAB_IDS: string[] = ['overview', 'files', 'diff', 'evidence', 'logs', 'remote', 'repos']

export function dockIcon(tabId: string): string {
  const icons: Record<string, string> = {
    'overview': 'gauge', 'files': 'folder-open', 'diff': 'file-diff', 'evidence': 'flask-conical',
    'logs': 'scroll-text', 'remote': 'smartphone', 'repos': 'git-fork'
  }
  return icons[tabId] ?? 'circle'
}

export function buildCommands(L: (k: string) => string, dockLabel: (tabId: string) => string): Cmd[] {
  const mk = (id: string, group: CmdGroup, label: string, icon: string, shortcut: string): Cmd =>
    ({ id, group, label, icon, shortcut })
  const list: Cmd[] = [
    mk('new-session', 'session', L('cmdk.newSession'), 'square-pen', 'Ctrl+N'),
    mk('stop', 'session', L('cmdk.stopTask'), 'square', ''),
    mk('toggle-sidebar', 'view', L('cmdk.toggleSidebar'), 'panel-left', 'Ctrl+B'),
    mk('toggle-inspector', 'view', L('cmdk.toggleInspector'), 'panel-right', 'Ctrl+Alt+I'),
    mk('open-settings', 'view', L('cmdk.openSettings'), 'settings', 'Ctrl+,'),
    mk('open-shortcuts', 'view', L('cmdk.openShortcuts'), 'keyboard', 'Ctrl+/')
  ]
  for (const t of DOCK_TAB_IDS) {
    list.push(mk('tab:' + t, 'inspector', L('cmdk.ctx').replace('{t}', dockLabel(t)), dockIcon(t), ''))
  }
  return list
}

export function filterCmds(cmds: Cmd[], query: string): Cmd[] {
  const q = query.trim().toLowerCase()
  if (q === '') return cmds.slice()
  return cmds.filter((c) => c.label.toLowerCase().includes(q))
}

export function groupCmds(hits: Cmd[], titleOf: (g: CmdGroup) => string): CmdSection[] {
  const out: CmdSection[] = []
  for (const c of hits) {
    let sec = out.find((s) => s.group === c.group)
    if (!sec) { sec = { group: c.group, title: titleOf(c.group), items: [] }; out.push(sec) }
    sec.items.push(c)
  }
  return out
}

export function flattenSections(sections: CmdSection[]): Cmd[] {
  return sections.flatMap((s) => s.items)
}

export function moveCursor(active: number, dir: number, n: number): number {
  if (n <= 0) return 0
  return (active + dir + n) % n
}

export function clampCursor(active: number, n: number): number {
  const m = n > 0 ? n - 1 : 0
  return active < m ? active : m
}

export interface ShortcutRow { k: string; d: string }

export function shortcutRows(L: (k: string) => string): ShortcutRow[] {
  const keys = ['Ctrl + K', 'Ctrl + N', 'Ctrl + ,', 'Ctrl + B', 'Ctrl + Alt + I', 'Ctrl + F', 'Ctrl + /',
    '↑ ↓ Enter', 'Enter', 'Shift + Enter', 'Ctrl + Enter', 'Esc']
  const descKeys = ['sc.palette', 'sc.newSession', 'sc.settings', 'sc.toggleSidebar', 'sc.toggleInspector', 'sc.search',
    'sc.help', 'sc.nav', 'sc.send', 'sc.newline', 'sc.sendNewline', 'sc.esc']
  return keys.map((k, i) => ({ k, d: L(descKeys[i]) }))
}

export type Hotkey = 'none' | 'palette' | 'new' | 'settings' | 'shortcuts' | 'sidebar' | 'inspector' | 'search'
export const KEY = {
  K: 2027, N: 2030, B: 2018, F: 2022, I: 2025, P: 2032, SLASH: 2064, COMMA: 2043,
  ENTER: 2054, ESC: 2070, SPACE: 2050, UP: 2012, DOWN: 2013
}

export function resolveHotkey(keyCode: number, ctrl: boolean, alt: boolean, shift: boolean): Hotkey {
  if (!ctrl) return 'none'
  if (alt) return (keyCode === KEY.I && !shift) ? 'inspector' : 'none'
  if (shift) return keyCode === KEY.P ? 'settings' : 'none'
  if (keyCode === KEY.K) return 'palette'
  if (keyCode === KEY.COMMA) return 'settings'
  if (keyCode === KEY.SLASH) return 'shortcuts'
  if (keyCode === KEY.N) return 'new'
  if (keyCode === KEY.B) return 'sidebar'
  if (keyCode === KEY.F) return 'search'
  return 'none'
}

/** Esc 层栈(Windows ui/layers.ts L11-31) */
export class LayerStack {
  private ids: string[] = []
  push(id: string): void { if (id !== '' && !this.has(id)) this.ids.push(id) }
  remove(id: string): void { const i = this.ids.indexOf(id); if (i >= 0) this.ids.splice(i, 1) }
  has(id: string): boolean { return this.ids.indexOf(id) >= 0 }
  pop(): string { return this.ids.length === 0 ? '' : (this.ids.pop() as string) }
  popAll(): string[] { const out: string[] = []; while (this.ids.length > 0) out.push(this.ids.pop() as string); return out }
  count(): number { return this.ids.length }
  peek(i: number): string { return i >= 0 && i < this.ids.length ? this.ids[i] : '' }
}

/** 侧栏列表键盘导航(Windows Sidebar.tsx L103-123) */
export function moveListCursor(cur: string, ids: string[], dir: number): string {
  if (ids.length === 0) return cur
  const i = ids.indexOf(cur)
  if (i < 0) return dir > 0 ? ids[0] : ids[ids.length - 1]
  return ids[(i + dir + ids.length) % ids.length]
}
