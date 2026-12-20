/**
 * v7 O3-7 命令面板 / 快捷键 / Esc 层级 纯逻辑(与 tests/cmdk.test.ts 同构, ArkTS 严格模式)
 * 基准: Windows components/CommandPalette.tsx L30-129(过滤/分组/环绕移动) · App.tsx L945-953(命令表) ·
 *       ui/layers.ts L11-31(层栈: 后开先关) · App.tsx L705-741(全局快捷键表) · i18n.ts L446-462(快捷键 12 条)
 */

/** 命令分组(Windows CommandGroup; 渲染序 = 组在 hits 中首次出现的顺序) */
export type CmdGroup = 'session' | 'view' | 'inspector'

export class Cmd {
  id: string = ''
  group: CmdGroup = 'session'
  label: string = ''
  icon: string = ''
  shortcut: string = ''
}

/** 检查器页签 id(Windows DOCK_TABS value; 与 DockPane.dockTabs() 顺序一致) */
export const DOCK_TAB_IDS: string[] = ['overview', 'files', 'diff', 'evidence', 'logs', 'remote', 'repos']

/** 命令表(Windows App.tsx L945-953 顺序; 标签由调用方按 locale 填) */
export function buildCommands(L: (k: string) => string, dockLabel: (tabId: string) => string): Cmd[] {
  const mk = (id: string, group: CmdGroup, label: string, icon: string, shortcut: string): Cmd => {
    const c = new Cmd()
    c.id = id; c.group = group; c.label = label; c.icon = icon; c.shortcut = shortcut
    return c
  }
  const list: Cmd[] = [
    mk('new-session', 'session', L('cmdk.newSession'), 'square-pen', 'Ctrl+N'),
    mk('stop', 'session', L('cmdk.stopTask'), 'square', ''),
    mk('toggle-sidebar', 'view', L('cmdk.toggleSidebar'), 'panel-left', 'Ctrl+B'),
    mk('toggle-inspector', 'view', L('cmdk.toggleInspector'), 'panel-right', 'Ctrl+Alt+I'),
    mk('open-settings', 'view', L('cmdk.openSettings'), 'settings', 'Ctrl+,'),
    mk('open-shortcuts', 'view', L('cmdk.openShortcuts'), 'keyboard', 'Ctrl+/')
  ]
  for (let i = 0; i < DOCK_TAB_IDS.length; i++) {
    const t = DOCK_TAB_IDS[i]
    const c = mk('tab:' + t, 'inspector', L('cmdk.ctx').replace('{t}', dockLabel(t)), dockIcon(t), '')
    list.push(c)
  }
  return list
}

/** 页签 id → 图标(Windows Inspector.tsx L20-27 icon; 与 DockPane 同源) */
export function dockIcon(tabId: string): string {
  const icons: Record<string, string> = {
    'overview': 'gauge', 'files': 'folder-open', 'diff': 'file-diff', 'evidence': 'flask-conical',
    'logs': 'scroll-text', 'remote': 'smartphone', 'repos': 'git-fork'
  }
  return icons[tabId] ?? 'circle'
}

/** 过滤(Windows L40: q === '' 全部; 否则 label 小写包含) */
export function filterCmds(cmds: Cmd[], query: string): Cmd[] {
  const q = query.trim().toLowerCase()
  if (q === '') {
    return cmds.slice()
  }
  const out: Cmd[] = []
  for (let i = 0; i < cmds.length; i++) {
    if (cmds[i].label.toLowerCase().includes(q)) {
      out.push(cmds[i])
    }
  }
  return out
}

export class CmdSection {
  group: CmdGroup = 'session'
  title: string = ''
  items: Cmd[] = []
}

/** 分组(Windows L43-55: 按命中序首现分组, 组内保持原序) */
export function groupCmds(hits: Cmd[], titleOf: (g: CmdGroup) => string): CmdSection[] {
  const out: CmdSection[] = []
  for (let i = 0; i < hits.length; i++) {
    const c = hits[i]
    let sec: CmdSection | null = null
    for (let j = 0; j < out.length; j++) {
      if (out[j].group === c.group) {
        sec = out[j]
        break
      }
    }
    if (sec === null) {
      sec = new CmdSection()
      sec.group = c.group
      sec.title = titleOf(c.group)
      out.push(sec)
    }
    sec.items.push(c)
  }
  return out
}

/** 展开(Windows L55 ordered = sections.flatMap) */
export function flattenSections(sections: CmdSection[]): Cmd[] {
  const out: Cmd[] = []
  for (let i = 0; i < sections.length; i++) {
    for (let j = 0; j < sections[i].items.length; j++) {
      out.push(sections[i].items[j])
    }
  }
  return out
}

/** 环绕移动(Windows L68: (a + dir + n) % n; n = 0 不动) */
export function moveCursor(active: number, dir: number, n: number): number {
  if (n <= 0) {
    return 0
  }
  return (active + dir + n) % n
}

/** 光标夹到范围内(Windows L56 cursor = min(active, max(0, len-1))) */
export function clampCursor(active: number, n: number): number {
  const m = n > 0 ? n - 1 : 0
  return active < m ? active : m
}

/** 全局快捷键表(Windows App.tsx L703-741 / i18n L446-462; 顺序即面板顺序) */
export class ShortcutRow {
  k: string = ''
  d: string = ''
}

export function shortcutRows(L: (k: string) => string): ShortcutRow[] {
  const keys: string[] = [
    'Ctrl + K', 'Ctrl + N', 'Ctrl + ,', 'Ctrl + B', 'Ctrl + Alt + I', 'Ctrl + F', 'Ctrl + /',
    '↑ ↓ Enter', 'Enter', 'Shift + Enter', 'Ctrl + Enter', 'Esc'
  ]
  const descKeys: string[] = [
    'sc.palette', 'sc.newSession', 'sc.settings', 'sc.toggleSidebar', 'sc.toggleInspector', 'sc.search',
    'sc.help', 'sc.nav', 'sc.send', 'sc.newline', 'sc.sendNewline', 'sc.esc'
  ]
  const out: ShortcutRow[] = []
  for (let i = 0; i < keys.length; i++) {
    const r = new ShortcutRow()
    r.k = keys[i]
    r.d = L(descKeys[i])
    out.push(r)
  }
  return out
}

/** 快捷键动作名 */
export type Hotkey = 'none' | 'palette' | 'new' | 'settings' | 'shortcuts' | 'sidebar' | 'inspector' | 'search'

/** 键值(ArkUI KeyCode 实值; 不引 @ohos.multimodalInput 以便单测) */
export class KeyCodes {
  K: number = 2027
  N: number = 2030
  B: number = 2018
  F: number = 2022
  I: number = 2025
  P: number = 2032
  SLASH: number = 2064
  COMMA: number = 2043
  ENTER: number = 2054
  ESC: number = 2070
  SPACE: number = 2050
  UP: number = 2012
  DOWN: number = 2013
  CTRL_LEFT: number = 2072
  CTRL_RIGHT: number = 2073
  ALT_LEFT: number = 2045
  ALT_RIGHT: number = 2046
  SHIFT_LEFT: number = 2047
  SHIFT_RIGHT: number = 2048
}
export const KEY: KeyCodes = new KeyCodes()

/**
 * 全局快捷键判定(Windows L716-737):
 *   需 Ctrl; Alt 时只认 i(无 shift); Shift 时只认 p; 其余 k / , / n / b / f。
 *   modal 时 n/b/f 由调用方忽略(此处只判定键), k/, 自身切换也由调用方处理。
 */
export function resolveHotkey(keyCode: number, ctrl: boolean, alt: boolean, shift: boolean): Hotkey {
  if (!ctrl) {
    return 'none'
  }
  if (alt) {
    if (keyCode === KEY.I && !shift) {
      return 'inspector'
    }
    return 'none'
  }
  if (shift) {
    if (keyCode === KEY.P) {
      return 'settings'
    }
    return 'none'
  }
  if (keyCode === KEY.K) {
    return 'palette'
  }
  if (keyCode === KEY.COMMA) {
    return 'settings'
  }
  if (keyCode === KEY.SLASH) {
    return 'shortcuts'
  }
  if (keyCode === KEY.N) {
    return 'new'
  }
  if (keyCode === KEY.B) {
    return 'sidebar'
  }
  if (keyCode === KEY.F) {
    return 'search'
  }
  return 'none'
}

/** Esc 层栈(Windows ui/layers.ts L11-31): 按 id 入栈, 后开先关; 关掉返回其 id, 空栈返回 '' */
export class LayerStack {
  private ids: string[] = []

  push(id: string): void {
    if (id === '' || this.has(id)) {
      return
    }
    this.ids.push(id)
  }

  remove(id: string): void {
    const i = this.ids.indexOf(id)
    if (i >= 0) {
      this.ids.splice(i, 1)
    }
  }

  has(id: string): boolean {
    return this.ids.indexOf(id) >= 0
  }

  /** 关最上层(Windows closeTopLayer): 返回被关的 id; 空栈 '' */
  pop(): string {
    if (this.ids.length === 0) {
      return ''
    }
    return this.ids.pop() as string
  }

  /** 关全部(Windows closeAllLayers): 返回按弹出序的 id 列表(栈顶先) */
  popAll(): string[] {
    const out: string[] = []
    while (this.ids.length > 0) {
      out.push(this.ids.pop() as string)
    }
    return out
  }

  count(): number {
    return this.ids.length
  }

  peek(i: number): string {
    return i >= 0 && i < this.ids.length ? this.ids[i] : ''
  }
}

/** 侧栏列表键盘导航(Windows Sidebar.tsx L103-123): 可见行间环绕; 跳过收起组由调用方只传可见行 */
export function moveListCursor(cur: string, ids: string[], dir: number): string {
  if (ids.length === 0) {
    return cur
  }
  let i = ids.indexOf(cur)
  if (i < 0) {
    // 无当前行: ↓ 取首行, ↑ 取尾行(Windows cur=-1: (-1+1)%n=0 / (cur<=0 → n-1))
    return dir > 0 ? ids[0] : ids[ids.length - 1]
  }
  return ids[(i + dir + ids.length) % ids.length]
}
