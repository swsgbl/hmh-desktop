/**
 * v7 自绘菜单(蓝本 §5.6 / §5.13; O3-6 F1 按 Windows ui.css L10-38 + ui/Menu.tsx 逐行对齐): Stack 条件子节点, 由父级 position + zIndex 200 摆放。
 *   菜单项 22 高(control-h-sm) · 圆角 5 · 容器 padding 5 圆角 8 · 玻璃(Th.glass + backdropBlur 24) · shadow-md ·
 *   hover/选中 = accent 底 + 白字 · 120ms 淡入 scale(.98→1) · 分组分隔线 h1 margin 5 0 · 标题行 .menu-label
 *   - 子菜单(O3-6, Windows Menu.tsx L74/L141-153): 悬停带 children 的项 140ms 后在右侧展开; 移到别的项即收;
 *     点击该项立即展开; 子项选中 → 发信号 + 整链关闭(父级 closeMenus)
 *   - 不用 .overlay()/bindMenu; 父级用 if (open) { Menu(...) } 条件渲染即可"关闭即卸载"
 *   - 选中项前缀 Check 路径图标(accent), disabled 项 label3 且不响应; v7 O2-a: 字符图标 → LucideIcon
 *   - 回调走 AppStorage 信号(与 Toolbar 同模式): menuReq=<value>, menuRev++
 */
import { Th, Metrics, Motion } from '../theme/Theme'
import { LucideIcon } from './LucideIcon'
import { MeasureText, MeasureOptions } from '@kit.ArkUI'   // POL3: 工作区行的名字实测宽度(tailMax)
import { MK, MenuKeyContext, menuKeyAction, menuKeyHeldWhileCovered, nextSelectableIndex } from '../model/MenuKeys'

export class MenuItem {
  id: string = ''
  label: string = ''
  checked: boolean = false
  disabled: boolean = false
  danger: boolean = false
  separatorAbove: boolean = false
  shortcut: string = ''
  icon: string = ''        // v7 O3-2: Lucide 名(文档菜单/⋯ 菜单; Windows AppMenu .mi-icon)
  meta: string = ''        // v7 O3-2: 右侧次要说明(模型菜单 = provider 名; 工作区菜单 = path)
  indent: boolean = false  // v7 O3-2: 语言子菜单平铺为两行(避 children), 左缩进 20
  isLabel: boolean = false  // v7 FIX-4(3): 菜单标题行(Windows ui.css .menu-label): 无图标槽, padding 4/8/3/8, subhead semibold label2
  children: MenuItem[] = []  // v7 O3-6: 非空 = 子菜单(右侧展开; Windows MenuItemData.children)
  removeAria: string = ''    // POL3: 非空 = 行尾一枚「移除」叉(工作区菜单; 网页版 .wsx 同款), 值 = 无障碍文字
  removeOff: boolean = false // POL3: 叉照画但禁用(当前工作区: 内核拒删, 不给一个只会报错的按钮)
}

/** Windows Menu.tsx L74 SUB_OPEN_DELAY_MS */
const SUB_OPEN_DELAY_MS = 140

/** Windows ui/position.ts L13 MARGIN 8 */
const MENU_MARGIN = 8

/** Windows ui/position.ts L12 DEFAULT_SIDE.offset 6(元素锚点: 按钮底边到菜单顶边的间距) */
const MENU_BELOW_OFFSET = 6
/** POL2(2027-01-01 真机): 菜单项里名字至少占菜单宽的这一份 —— 右侧次要说明(路径 / 服务商名)再长也只能挤到这里为止。
 *  取证机实测(改前): 工作区菜单里路径一长, 名字只剩约 20px, 全成了「l…」「c…」。 */
const MENU_LABEL_MIN_SHARE: number = 0.36
/** 行里还有快捷键时给它留的宽度(「Ctrl+Shift+P」一类的 callout 文字) */
const MENU_SHORTCUT_W: number = 62
/** POL3: 行尾「移除」叉的图标位(与图标位 16 同宽) */
const MENU_REMOVE_W: number = 16
/** POL3: 行尾「移除」叉发出的信号前缀 —— 值 = 前缀 + 项 id;宿主按前缀分流到「移除」, 不当作选中那一项 */
export const MENU_REMOVE_PREFIX = 'remove:'
/** POL3: 信号值是这个前缀开头时返回项 id, 否则返回空串 */
export function menuRemoveId(v: string): string {
  return v.startsWith(MENU_REMOVE_PREFIX) ? v.slice(MENU_REMOVE_PREFIX.length) : ''
}

/** FIX-12(①): 菜单内容总高(含上下 padding 5)—— 行高规则同 AppMenu.rowH(标题 21 / 普通 22 / 分隔线另计 11) */
export function menuHeight(items: MenuItem[]): number {
  let h = Metrics.menuPad * 2
  for (let i = 0; i < items.length; i++) {
    const m = items[i]
    if (m.separatorAbove) {
      h += 11   // 分隔线项自身不渲染行(O3-17): 1 + margin 5×2, 与 Windows .menu-sep 同
    } else {
      h += m.isLabel ? 21 : Metrics.menuItemH
    }
  }
  return h
}

/** POL3: 一段文字的像素宽(实测 × 1.15 —— 实测比正文真正渲染出来略窄; 2027-01-01 真机: 量 68 的名字渲染出来要 76 以上) */
function menuTextW(s: string, size: number): number {
  if (s === '') {
    return 0
  }
  const opts: MeasureOptions = { textContent: s, fontSize: size }
  return Math.round(MeasureText.measureText(opts) * 1.15)
}

/** POL3: 一行里名字与右侧次要说明之外的固定部分: 内边距 8×2 + 勾位 / 图标位 / 子菜单箭头 / 「移除」叉 / 快捷键, 各带 7 的间距
 *  (勾位 / 图标位按整张菜单里有没有定 —— 与 AppMenu.anyCheck / anyIcon 同一规则) */
export function menuRowFixed(items: MenuItem[], m: MenuItem): number {
  let check: boolean = false
  let icon: boolean = false
  for (let i = 0; i < items.length; i++) {
    check = check || items[i].checked || items[i].children.length > 0
    icon = icon || items[i].icon !== '' || items[i].children.length > 0
  }
  let fixed: number = 39
  if (check) {
    fixed += 12 + 7
  }
  if (icon) {
    fixed += 16 + 7
  }
  if (m.children.length > 0) {
    fixed += 12 - 3 + 7
  }
  if (m.removeAria !== '') {
    fixed += MENU_REMOVE_W + 7   // POL3: 行尾的「移除」叉也要占地方
  }
  if (m.shortcut !== '') {
    fixed += MENU_SHORTCUT_W
  }
  return fixed
}

/** POL3: 菜单的实际宽度 —— 带「移除」叉的菜单(工作区菜单)随内容加宽(Windows 的 .menu 只有 min-width 200, 是内容撑开的):
 *  最宽的一行 = 固定部分 + 名字(留 8 余量) + 所在位置(至多 110); 封顶 380; 别的菜单 = 宿主给的宽度。
 *  宿主定位菜单时也用它 —— 2027-01-01 真机: 文件页的菜单按 264 定位, 加宽后叉那一列被裁在窗口外, 点不到。 */
export function menuWidthFor(items: MenuItem[], base: number): number {
  let w: number = base
  for (let i = 0; i < items.length; i++) {
    const m = items[i]
    if (m.removeAria === '') {
      continue
    }
    const tail: number = Math.min(110, menuTextW(m.meta, Metrics.fontCallout))
    w = Math.max(w, menuRowFixed(items, m) + menuTextW(m.label, Metrics.fontBody) + 8 + tail)
  }
  return Math.min(380, w)
}

/** FIX-12(①): 光标点锚点菜单按窗口钳位(镜像 Windows position.ts placeFloating L24-46, offset=0 = Sidebar.tsx L189):
 *  下方放不下且上方放得下 → 向上翻; left 钳 [8, vpW-8-w]; top 钳 [8, vpH-8]; maxH = min(下方剩余, 60% 窗高)(Menu.tsx L195)。
 *  与 tests/menu-place.ts 同构。 */
export function placeMenuPoint(x: number, y: number, w: number, h: number, vpW: number, vpH: number): PlaceMenu {
  const p: PlaceMenu = { left: x, top: y, above: false, maxH: 0 }
  if (p.top + h > vpH - MENU_MARGIN && y - h >= MENU_MARGIN) {
    p.top = y - h
    p.above = true
  }
  p.left = Math.max(MENU_MARGIN, Math.min(p.left, vpW - MENU_MARGIN - w))
  p.top = Math.max(MENU_MARGIN, Math.min(p.top, vpH - MENU_MARGIN))
  p.maxH = Math.min(vpH - MENU_MARGIN - p.top, Math.round(vpH * 0.6))
  return p
}

/** FIX-38(1): 元素锚点菜单(检查器「文件」页签工作区弹出钮 = Windows Inspector FilesPane L160 → ui/position.ts DEFAULT_SIDE
 *  { align:'start', side:'bottom', offset:6 } + placeFloating L24-46 bottom 分支):
 *  left = 按钮左缘(与按钮左对齐); top = 按钮底边 + 6; 下方放不下且上方放得下 → 翻到按钮上方(按钮顶边 - 6 - 高);
 *  再整体钳进视口、四边留 8。返回窗口坐标。与 tests/fix38-menu-below.ts 同构。 */
export function placeMenuBelow(anchorLeft: number, anchorTop: number, anchorBottom: number, w: number, h: number,
  vpW: number, vpH: number): PlaceMenu {
  const p: PlaceMenu = { left: anchorLeft, top: anchorBottom + MENU_BELOW_OFFSET, above: false, maxH: 0 }
  if (p.top + h > vpH - MENU_MARGIN && anchorTop - MENU_BELOW_OFFSET - h >= MENU_MARGIN) {
    p.top = anchorTop - MENU_BELOW_OFFSET - h
    p.above = true
  }
  p.left = Math.max(MENU_MARGIN, Math.min(p.left, vpW - MENU_MARGIN - w))
  p.top = Math.max(MENU_MARGIN, Math.min(p.top, vpH - MENU_MARGIN))
  p.maxH = vpH - MENU_MARGIN - p.top
  return p
}

export class PlaceMenu {
  left: number = 0
  top: number = 0
  above: boolean = false
  maxH: number = 0
}

/** LOC-F3l:把焦点交给某个节点;要不到(节点已经没了 / 不可获焦)就算了, 不影响鼠标 */
export function focusMenuNode(id: string): void {
  try {
    focusControl.requestFocus(id)
  } catch (e) {
    // 要不到焦点不算错
  }
}

@Component
export struct AppMenu {
  @StorageProp('themeRev') themeRev: number = 0   // O2-e: 深色依赖
  @StorageProp('transRev') transRev: number = 0   // O3-6: 减少透明度依赖(Th.glass)
  /** FIX-4: 主题取值出口(方法体内读 this.themeRev → ArkUI 运行时把该属性登记为依赖; themeRev 变 → 此处重算)。
   *  根节点的 .opacity(themeRev) 挂钩不会传给子节点; getter 出口在本平台冷启动即崩(TypeError)——一律方法出口。 */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }
  @Prop items: MenuItem[]
  @Prop signalKey: string = 'menuReq'
  @Prop menuW: number = 200
  @State hover: string = ''
  /** LOC-F3l:键盘光标(高亮项的下标);-1 = 还没有。高亮沿用 hover 这一个状态(鼠标与键盘共用, Windows 的 active 只有一个) */
  private kbIndex: number = -1
  /** LOC-F3l:非空 = 这个菜单认键盘(容器以它为 id、可获焦);空 = 不认(没接线的宿主保持原样) */
  @Prop focusId: string = ''
  /** LOC-F3l:关掉时把焦点还给哪个节点(触发钮 / 父菜单);空 = 不管(焦点回到根容器, 与以前一样) */
  @Prop returnFocusId: string = ''
  /** LOC-F3l:一开始就高亮第一项(键盘打开的子菜单) */
  @Prop startAtFirst: boolean = false
  /** LOC-F3l:本菜单是子菜单时, 它挂在父菜单的哪一项上(← / Esc 关掉之后父菜单的高亮回到这一项) */
  @Prop ownerId: string = ''
  /** LOC-F3l:Esc 在这里关自己 —— 不在根容器层栈里的菜单(侧栏过滤 / 文件页工作区)才要(Windows 每个菜单都挂 useEscapeLayer);根层的菜单照旧冒到根容器去关最上面一层 */
  @Prop escCloses: boolean = false
  /** LOC-F3m:非空 = 光标到了第几项就写进这个 AppStorage 键(宿主的长列表菜单据此把光标行滚进视野);空 = 不写, 一切照旧 */
  @Prop cursorKey: string = ''
  /** LOC-F3l:子菜单里按 ←、或者没有光标的时候按 Enter → 请宿主关掉本菜单 */
  onClose: () => void = () => {}
  /** 子菜单是不是键盘展开的(→ / Enter):是 → 子菜单一开始高亮第一项并拿焦点;悬停展开的只展开 */
  @State subKeyboard: boolean = false
  /** 容器此刻有没有焦点(关掉时只在焦点还在菜单里的时候才把它还给触发钮) */
  private menuFocused: boolean = false
  /** 宿主渲染的子菜单关掉之后把光标放回它挂的那一项(子菜单消失时发 menuKbReq / menuKbRev) */
  @StorageProp('menuKbRev') @Watch('onMenuKbBack') menuKbRev: number = 0
  /** LOC-F3l:命令面板 / 快捷键面板盖在上面的时候 = true, 菜单里移动 / 选中的键拦住不动(Windows:焦点在面板里, 菜单收不到按键;这个平台上面板的搜索框自己拿不到焦点, 焦点还留在菜单里) */
  @StorageProp('menuKbCovered') menuKbCovered: boolean = false
  /** LOC-F3l:打开的时候「全局快捷键一并关掉全部浮层」发生过几次;关掉的时候数变了 = 不是用户对着这个菜单按的 Esc / Enter, 不把焦点还给触发钮 */
  private openedCloseAll: number = 0
  @State subId: string = ''       // O3-6: 当前展开子菜单所属项 id('' = 无)
  @State subY: number = 0         // O3-6: 子菜单锚点 y(菜单容器内 = padding 5 + 前序行高之和)
  /** O3-6: 本菜单在窗口内的 x 与窗口内容宽(由宿主传入; Area.position 是父相对值=0 不可用, AppStorage 无 winW) → 子菜单出窗翻左 */
  @Prop originX: number = 0
  @Prop winW: number = 1160
  /** POL4: 宿主给的可用高度(菜单顶边到窗口下沿留 8);内容比它高时装进 Scroll。0 = 不限(没接线的宿主保持原样) */
  @Prop maxH: number = 0
  /** FIX-8(④): 非空 = 子菜单不由本 Stack 渲染(本平台 Stack 不渲染负偏移子节点 → 翻左的子菜单被裁),
   *  而是写 AppStorage[subHostKey] = { id, y }(y = 子菜单顶部在菜单容器内的 y); 宿主在同层用绝对 position 渲染
   *  (等价 Windows Menu.tsx L229-240 portal 到 body + side=right flip)。收起/卸载时写 { id:'', y:0 }。 */
  @Prop subHostKey: string = ''
  private subTimer: number = -1

  /** O3-6: 子菜单 x 偏移(Windows useFloatingPosition 的 flip 中间件: 右侧放不下 → 翻到左侧) */
  private subX(): number {
    const need = this.originX + this.menuW + 6 + this.menuW
    return need > this.winW ? -(this.menuW + 6) : (this.menuW + 6)
  }

  aboutToAppear(): void {
    this.openedCloseAll = AppStorage.get<number>('menuKbCloseAll') ?? 0
    if (this.focusId === '') {
      return
    }
    if (this.startAtFirst) {
      this.setCursor(nextSelectableIndex(this.selectableFlags(), -1, 1))
    }
    // 悬停展开的子菜单不拿焦点(Windows:子菜单只在键盘展开时才把焦点移进去);根菜单一打开就拿
    if (this.ownerId === '' || this.startAtFirst) {
      const id = this.focusId
      setTimeout(() => { focusMenuNode(id) }, 30)
    }
  }

  /** 每一项能不能用键盘选中(Windows selectable):普通项且没禁用;分隔线、标题行不算 */
  private selectableFlags(): boolean[] {
    const out: boolean[] = []
    for (let i = 0; i < this.items.length; i++) {
      const m = this.items[i]
      out.push(!this.isSepRow(m) && !m.isLabel && !m.disabled)
    }
    return out
  }

  /** 光标落到第 index 项:高亮跟着走(鼠标与键盘共用 hover 这一个状态, Windows 的 active 只有一个) */
  private setCursor(index: number): void {
    if (index < 0 || index >= this.items.length) {
      return
    }
    this.kbIndex = index
    this.hover = this.items[index].id
    this.tellCursor(index)
  }

  /** LOC-F3m:光标进了第 index 项 → 告诉宿主(cursorKey 为空的宿主不通知;鼠标悬停与键盘移光标都走这里, 已在视野里时宿主不会动) */
  private tellCursor(index: number): void {
    if (this.cursorKey !== '') {
      AppStorage.setOrCreate(this.cursorKey, index)
    }
  }

  aboutToDisappear(): void {
    this.clearSubTimer()
    if (this.subHostKey !== '' && AppStorage.get<string>(this.subHostKey + 'Id') !== undefined) {
      AppStorage.setOrCreate(this.subHostKey + 'Id', '')
    }
    // LOC-F3l(Windows Menu.tsx L110-116 卸载时焦点「随菜单一起没了」→ 还给触发钮):只在本菜单有焦点时才还, 且不是被全局快捷键一并关掉的
    // (那时 Ctrl+F 的侧栏搜索框要接着拿焦点 —— 它的请求排在前面, 这里再还就把它的焦点抢走了;取证机探针实测);
    // 子菜单还顺手通知父菜单「光标回到我挂的那一项」
    if (this.focusId !== '' && this.menuFocused && (AppStorage.get<number>('menuKbCloseAll') ?? 0) === this.openedCloseAll) {
      const back = this.returnFocusId
      const owner = this.ownerId
      if (owner !== '') {
        AppStorage.setOrCreate('menuKbReq', owner)
        AppStorage.setOrCreate('menuKbRev', (AppStorage.get<number>('menuKbRev') ?? 0) + 1)
      }
      if (back !== '') {
        // 就在消失的这一下还(Windows 卸载清理的次序):同一帧里若有别的层自己要焦点(Ctrl+F 的侧栏搜索框、「引用」选择器的搜索框), 它们的请求排在后面、自然后到先得;
        // 隔 30ms 再还反而会把它们刚拿到的焦点抢走
        focusMenuNode(back)
      }
    }
  }

  /** 独立分隔线条目(label 空 + separatorAbove): 自身不渲染行, 只占 11(1 + 上下 margin 5)。
   *  带 label 的 separatorAbove 是 Windows 语义「此项上方画线」(Sidebar.ctxItems 归档项) —— 行照常渲染。 */
  private isSepRow(m: MenuItem): boolean {
    return m.separatorAbove && m.label === ''
  }

  /** 行高: 标题行 17 / 普通行 22; 分隔线另计 11 */
  private rowH(m: MenuItem): number {
    const row = this.isSepRow(m) ? 0 : (m.isLabel ? 17 : Metrics.menuItemH)   // O3-17: Windows ws 菜单标题文字 y55h14 → 首项 72 = 17
    return m.separatorAbove ? row + 11 : row   // 分隔线(1 + 上下 margin 5)无论独立条目还是「上方画线」都占 11
  }

  /** 第 index 行顶部的 y(容器内) */
  private rowTop(index: number): number {
    let y = Metrics.menuPad
    for (let i = 0; i < index && i < this.items.length; i++) {
      y += this.rowH(this.items[i])
    }
    return y
  }

  private clearSubTimer(): void {
    if (this.subTimer >= 0) {
      clearTimeout(this.subTimer)
      this.subTimer = -1
    }
  }

  /** 悬停进入某项(Windows Menu.tsx L141-153): 有 children → 140ms 后展开; 否则立即收起 */
  private scheduleSub(m: MenuItem, index: number): void {
    this.clearSubTimer()
    if (!m.disabled && m.children.length > 0) {
      const id = m.id
      const y = this.rowTop(index)
      this.subTimer = setTimeout(() => {
        this.subTimer = -1
        this.subId = id
        this.subY = y
        this.subKeyboard = false
        this.publishSub(id, y)
      }, SUB_OPEN_DELAY_MS)
      return
    }
    this.subId = ''
    this.publishSub('', 0)
  }

  /** FIX-8(④): 子菜单状态发布给宿主(subHostKey 非空时) */
  private publishSub(id: string, y: number): void {
    if (this.subHostKey === '') {
      return
    }
    AppStorage.setOrCreate(this.subHostKey + 'Id', id)
    AppStorage.setOrCreate(this.subHostKey + 'Y', y)
    AppStorage.setOrCreate(this.subHostKey + 'Kb', id !== '' && this.subKeyboard)
  }

  private hasSub(m: MenuItem): boolean {
    return m.children.length > 0
  }

  /** O3-6: 行是否处于选中态(hover 且非 disabled) → 文字/图标/勾/tail 全部切 on-accent 白(Windows .is-active)
   *  FIX-6: 子菜单展开时父行保持高亮(Windows Menu.tsx L205-216: 高亮跟 active 走, 子菜单只在父行 active 期间存在;
   *  指针进了子菜单父行仍是 accent 底白字); 悬停到别的行时 scheduleSub 照旧清 subId, 高亮随之转移 */
  private isActive(m: MenuItem): boolean {
    return (this.hover === m.id || this.subId === m.id) && !m.disabled
  }

  /** 主文字色: 选中 → 白; danger → redText; disabled → label3; 否则 label */
  private ink(m: MenuItem): string {
    if (this.isActive(m)) {
      return this.tc(Th.c.onAccent)
    }
    return m.danger ? this.tc(Th.c.redText) : (m.disabled ? this.tc(Th.c.label3) : this.tc(Th.c.label))
  }

  /** 次要色(图标位 / tail / 箭头): 选中 → 白; 否则 label2 */
  private ink2(m: MenuItem): string {
    return this.isActive(m) ? this.tc(Th.c.onAccent) : this.tc(Th.c.label2)
  }

  /** 任一项有 checked/children → 所有项预留勾位; 有 icon/children → 预留图标位(Windows L191-192) */
  private anyCheck(): boolean {
    for (let i = 0; i < this.items.length; i++) {
      const m = this.items[i]
      if (m.checked || m.children.length > 0) {
        return true
      }
    }
    return false
  }

  /** POL2: 这一行的次要说明(meta)最宽多少 —— 不超过菜单宽的 58%(Windows .menu-tail max-width), 同时给名字留足
   *  MENU_LABEL_MIN_SHARE 份: 行宽 − 左右内边距 16 − tail 的左外边距 16 − 名字与 tail 的间距 7 − 勾位 / 图标位 / 子箭头
   *  (各带 7 的间距)− 快捷键位。 */
  /** 一行里名字与右侧次要说明之外的固定部分(menuRowFixed, 按本菜单的项算) */
  private rowFixed(m: MenuItem): number {
    return menuRowFixed(this.items, m)
  }

  /** POL3: 本菜单的实际宽度 —— 带「移除」叉的随内容加宽, 别的 = 宿主给的宽度(menuWidthFor) */
  private widthNow(): number {
    return menuWidthFor(this.items, this.menuW)
  }

  private tailMax(m: MenuItem): number {
    const fixed: number = this.rowFixed(m)
    // POL3: 行尾带「移除」叉的行(工作区菜单)名字优先: 名字按实测宽度留足(封顶菜单宽的一半), 剩下的才给所在位置
    //   (至少 40, 这时名字自己让出一点)。2027-01-01 真机(264 宽): 按固定份额算, 「loc3-picked」「hmh-desktop」全成了「loc3-…」。
    if (m.removeAria !== '') {
      const w: number = this.widthNow()
      const nameWant: number = Math.min(menuTextW(m.label, Metrics.fontBody) + 8, Math.round(w * 0.5))
      return Math.max(40, Math.min(Math.round(w * 0.58), w - fixed - nameWant))
    }
    const room: number = this.menuW - fixed - Math.round(this.menuW * MENU_LABEL_MIN_SHARE)
    return Math.max(24, Math.min(Math.round(this.menuW * 0.58), room))
  }

  private anyIcon(): boolean {
    for (let i = 0; i < this.items.length; i++) {
      const m = this.items[i]
      if (m.icon !== '' || m.children.length > 0) {
        return true
      }
    }
    return false
  }

  /** 子菜单选中: 发信号 + 整链关闭(父级 menuRev → closeMenus) */
  private pickSub(child: MenuItem): void {
    if (child.disabled) {
      return
    }
    AppStorage.setOrCreate(this.signalKey, child.id)
    AppStorage.setOrCreate('menuRev', (AppStorage.get<number>('menuRev') ?? 0) + 1)
  }

  /** POL3: 行尾「移除」叉 → 信号值 = 「remove:」+ 项 id, 菜单照常关(宿主的 onPick / menuRev 那条链) */
  private pickRemove(m: MenuItem): void {
    if (m.removeOff) {
      return
    }
    AppStorage.setOrCreate(this.signalKey, MENU_REMOVE_PREFIX + m.id)
    AppStorage.setOrCreate('menuRev', (AppStorage.get<number>('menuRev') ?? 0) + 1)
  }

  private pick(m: MenuItem, index: number, keyboard: boolean = false): void {
    if (m.disabled) {
      return
    }
    if (this.hasSub(m)) {
      // Windows Menu.tsx L158: 有 children → 点击只展开
      this.clearSubTimer()
      this.subId = m.id
      this.subY = this.rowTop(index)
      this.subKeyboard = keyboard
      this.publishSub(m.id, this.subY)
      return
    }
    AppStorage.setOrCreate(this.signalKey, m.id)
    AppStorage.setOrCreate('menuRev', (AppStorage.get<number>('menuRev') ?? 0) + 1)
  }

  /** LOC-F3l(Windows Menu.tsx L167-186 onKeyDown):菜单里的按键。↓ ↑ Home End 移光标;Enter / 空格选中光标所在的项(没有光标 = 关菜单,
   *  与 Windows 上「焦点还在触发钮上时按 Enter = 收起」一样);→ 展开光标所在项的子菜单;← 子菜单关自己;Tab 拦住;
   *  没有动作的 ← → 也拦下(这个平台上没人处理的方向键会触发系统的焦点导航, 把焦点从菜单里移走);
   *  Esc:根层的菜单不拦(根容器照旧关最上面一层), 不在根层栈里的菜单自己关。返回 true = 菜单处理了这个键。 */
  private onMenuKey(e: KeyEvent): boolean {
    if (e.type !== KeyType.Down) {
      return false
    }
    const has = this.kbIndex >= 0 && this.kbIndex < this.items.length
    const m: MenuItem = has ? this.items[this.kbIndex] : new MenuItem()
    const ctx = new MenuKeyContext()
    ctx.cursor = this.kbIndex
    ctx.cursorHasSub = has && !m.disabled && m.children.length > 0
    ctx.isSub = this.ownerId !== ''
    ctx.escCloses = this.escCloses
    const act = menuKeyAction(e.keyCode, ctx)
    // 命令面板 / 快捷键面板盖在上面:移动 / 选中的键拦住不动, 焦点留在菜单里(Windows:那时按键归面板);Esc 照旧往根容器冒, 面板关掉之后菜单接着认键盘
    if (this.menuKbCovered && menuKeyHeldWhileCovered(act)) {
      return true
    }
    if (act === 'down') {
      this.moveCursor(nextSelectableIndex(this.selectableFlags(), this.kbIndex, 1))
    } else if (act === 'up') {
      this.moveCursor(nextSelectableIndex(this.selectableFlags(), this.kbIndex, -1))
    } else if (act === 'home') {
      this.moveCursor(nextSelectableIndex(this.selectableFlags(), -1, 1))
    } else if (act === 'end') {
      this.moveCursor(nextSelectableIndex(this.selectableFlags(), -1, -1))
    } else if (act === 'enter') {
      if (has) {
        this.pick(m, this.kbIndex, true)
      } else {
        this.onClose()
      }
    } else if (act === 'right') {
      if (has) {
        this.openSubByKeyboard(m, this.kbIndex)
      }
    } else if (act === 'left') {
      this.onClose()
    } else if (act === 'escape') {
      this.onClose()
    }
    return act !== 'none'
  }

  /** 光标移到第 index 项;别的项上的子菜单随之收起(Windows:子菜单只在它挂的那一项 active 期间存在) */
  private moveCursor(index: number): void {
    if (index < 0 || index >= this.items.length) {
      return
    }
    this.clearSubTimer()
    this.setCursor(index)
    const m = this.items[index]
    if (this.subId !== '' && m.id !== this.subId) {
      this.closeSub()
    }
  }

  /** → / Enter 展开光标所在项的子菜单(Windows openSub(i, keyboard = true)) */
  private openSubByKeyboard(m: MenuItem, index: number): void {
    this.clearSubTimer()
    this.setCursor(index)
    this.subKeyboard = true
    this.subId = m.id
    this.subY = this.rowTop(index)
    this.publishSub(m.id, this.subY)
  }

  /** 收子菜单:状态与宿主那边一起收 */
  private closeSub(): void {
    this.subId = ''
    this.publishSub('', 0)
  }

  /** 自己栈里渲染的子菜单按了 ←(Windows 子菜单 onClose:closeSub + setActive(sub) + focusItem(sub)):光标回到它挂的那一项 */
  private subClosedByChild(): void {
    const id = this.subId
    this.closeSub()
    for (let i = 0; i < this.items.length; i++) {
      if (this.items[i].id === id) {
        this.setCursor(i)
        return
      }
    }
  }

  /** 宿主渲染的子菜单关掉了(← / Esc):它消失时发 menuKbReq / menuKbRev;只有还挂着这个子菜单的父菜单才接 */
  private onMenuKbBack(): void {
    const id = AppStorage.get<string>('menuKbReq') ?? ''
    if (id !== '' && this.subId === id) {
      for (let i = 0; i < this.items.length; i++) {
        if (this.items[i].id === id) {
          this.setCursor(i)
          return
        }
      }
    }
  }

  private subItems(): MenuItem[] {
    for (let i = 0; i < this.items.length; i++) {
      if (this.items[i].id === this.subId) {
        return this.items[i].children
      }
    }
    return []
  }

  /** POL4: 菜单主体(行列表 + 玻璃浮层外观)。单独成一个 builder:内容比宿主给的可用高度高时要把它装进 Scroll(见 build) */
  @Builder
  menuBody() {
    Column({ space: 0 }) {
      ForEach(this.items, (m: MenuItem, index: number) => {
        if (m.separatorAbove) {
          // Windows .menu-sep: height 1, margin 5 0(独立分隔线条目, 或真实项的「上方画线」)
          Row()
            .width('100%')
            .height(1)
            .backgroundColor(this.tc(Th.c.separator))
            .margin({ top: Metrics.menuPad, bottom: Metrics.menuPad })
        }
        // 独立分隔线条目自身不渲染普通行(Windows .menu-sep 不是 .menu-item; 旧实现把 sep 当空 label 行多占 22px → 分组间距 55 对 33)
        if (this.isSepRow(m)) {
          // no row for the separator item itself
        } else if (m.isLabel) {
          // v7 FIX-4(3): 标题行 = Windows ui.css L38 `.menu-label { padding: 4px 8px 3px; font: subheadline(11);
          //   font-weight: semibold; color: label-secondary }` —— 无图标槽、无 16+8 缩进(深开鸿旧实现把标题当普通行,
          //   墨迹从 x=44 起; Windows 基准 win-workspace-menu-light.png 墨迹距菜单左缘 12px = 5(menuPad)+8-1)
          Text(m.label)
            .fontSize(Metrics.fontSubhead)
            .fontWeight(600)
            .fontColor(this.tc(Th.c.label2))
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            // O3-17: 不设 width 100% —— 包内容, dump 外框 = Windows 内容框(x 157 对 149 口径差)
            // O3-17: 行高锁 14 + 下 3 = 17(Windows 标题 y55 → 首项 y72); 上留白由菜单 pad 5 承担
            .lineHeight(14)
            .alignSelf(ItemAlign.Start)   // Column 默认居中; 包内容后需显式靠左
            // O3-17: padding → margin: dump 外框 = Windows 内容框(x 157 对 149 的口径差); 左 8 + 下 3 = 行高 17
            .margin({ left: 8, bottom: 3 })
        } else {
        // 普通项(Windows .menu-item: flex gap 7, h 22, padding 0 8, radius 5, body 13, nowrap)
        Row({ space: 7 }) {
          // 勾位 12(Windows .menu-check): 选中 ✓; 勾菜单中所有项预留
          if (this.anyCheck()) {
            Row() {
              if (m.checked) {
                // LOC-F3h:Windows ui.css L26 .menu-check = accent(L28 高亮行继承白), 不是主文字色; 描边 1.75
                LucideIcon({ name: 'check', side: 12, color: this.isActive(m) ? this.tc(Th.c.onAccent) : this.tc(Th.c.accent) })
              }
            }
            .width(12)
            .height(12)
            .flexShrink(0)
            .justifyContent(FlexAlign.Center)
          }
          // 图标位 16(Windows .menu-icon 16, label-secondary; 选中态继承)
          if (this.anyIcon()) {
            Row() {
              if (m.icon !== '') {
                LucideIcon({ name: m.icon, side: 16, color: this.ink2(m) })   // LOC-F3h:Windows ui.css L27 .menu-icon 16、label-secondary; 描边 1.75
              }
            }
            .width(16)
            .height(16)
            .flexShrink(0)
            .justifyContent(FlexAlign.Center)
          }
          Text(m.label)
            .fontSize(Metrics.fontBody)
            .fontColor(this.ink(m))
            .layoutWeight(1)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          // 右侧 tail(Windows .menu-tail: margin-left auto = space-lg 16, max-w 58%, callout 12, secondary)
          if (m.meta !== '' || m.shortcut !== '') {
            Row({ space: 6 }) {
              if (m.meta !== '') {
                Text(m.meta)
                  .fontSize(Metrics.fontCallout)
                  .fontColor(this.ink2(m))
                  .constraintSize({ maxWidth: this.tailMax(m) })   // POL2: 给名字留足, 路径挤到这里为止
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .flexShrink(0)
              }
              if (m.shortcut !== '') {
                Text(m.shortcut)
                  .fontSize(Metrics.fontCallout)
                  .fontColor(this.ink2(m))
                  .flexShrink(0)
              }
            }
            .margin({ left: 16 })
            .flexShrink(0)
          }
          // 子菜单箭头(Windows .menu-sub-caret: chevron-right 12, margin-left -3)
          if (this.hasSub(m)) {
            LucideIcon({ name: 'chevron-right', side: 12, color: this.ink2(m) })
              .margin({ left: -3 })
          }
          // POL3: 行尾「移除」叉(工作区菜单; 网页版 .wsx 同款)。当前工作区那行照画但禁用(内核拒删当前工作区)
          if (m.removeAria !== '') {
            Row() {
              LucideIcon({ name: 'x', side: 12, color: this.ink2(m) })
            }
            .width(MENU_REMOVE_W)
            .height(16)
            .flexShrink(0)
            .justifyContent(FlexAlign.Center)
            .borderRadius(4)
            .opacity(m.removeOff ? 0.35 : 1)
            .id('mk-remove-' + m.id)   // 取证用: dumpLayout 里按这个 id 量叉的位置
            .accessibilityText(m.removeAria)
            .onClick(() => {
              this.pickRemove(m)
            })
          }
        }
        .width('100%')
        .height(Metrics.menuItemH)
        .padding({ left: m.indent ? 28 : 8, right: 8 })
        .borderRadius(Metrics.menuItemRadius)
        // 选中 = accent 底; 行内所有文字/图标随之切白(Windows .menu-item.is-active color: on-accent)
        .linearGradient(Th.solid(this.isActive(m) ? this.tc(Th.c.accent) : Color.Transparent))
        .animation({ duration: Th.dur(Motion.fast), curve: Motion.ease })
        .onClick(() => this.pick(m, index))
        .onHover((h: boolean) => {
          this.hover = h ? m.id : ''
          if (h) {
            this.kbIndex = index   // LOC-F3l:鼠标进了哪一行, 键盘光标就跟到哪一行(Windows onMouseEnter → setActive(i))
            this.tellCursor(index)
            this.scheduleSub(m, index)
          } else {
            this.clearSubTimer()
          }
        })
        }
      }, (m: MenuItem) => m.id)
    }
    .width(this.widthNow())
    .padding(Metrics.menuPad)
    // O3-6 F1: 玻璃浮层(Windows .menu background glass-float + backdrop-filter blur 24; 减少透明度 → bgGlassSolid)
    .backgroundColor(this.tc(Th.glass()))
    .backdropBlur(24)
    .borderRadius(Metrics.menuRadius)
    // O3-17: 去掉 .border(0.5) 描边 —— ArkUI 把 0.5 取整为 1px 且每侧占尺寸(菜单项 188 对 Windows 190), 而 compileSdk 20 的 shadow() 不收数组,
    //   无法像 Windows box-shadow 那样不占尺寸地画 0.5 描边; 视觉上玻璃浮层 + drop shadow 已足够, 描边差异列「等监督者定」。
    .opacity(this.themeRev >= 0 ? 1 : 1)   // O2-e: 主题依赖(themeRev 变 → 重绘 Th.c.*)
    .opacity(this.transRev >= 0 ? 1 : 1)   // O3-6: 透明度依赖(Th.glass)
    // shadow-md 后两层: 0 2 6 黑 10% + 0 8 20 黑 8%
    .shadow({ radius: 20, color: '#14000000', offsetY: 8 })
    .transition(TransitionEffect.OPACITY.combine(TransitionEffect.scale({ x: 0.98, y: 0.98 }))
      .animation({ duration: Th.dur(Motion.fast), curve: Motion.easeOut }))
  }

  /** POL4: 内容比宿主给的可用高度高(maxH > 0 时才判)→ 菜单里要能滚(Windows 的 .menu 是 overflow-y: auto; 这边此前直接被裁掉, 底下的行点不到) */
  private needsScroll(): boolean {
    return this.maxH > 0 && menuHeight(this.items) > this.maxH
  }

  build() {
    Stack({ alignContent: Alignment.TopStart }) {
    if (this.needsScroll()) {
      // POL4: 高度封在可用高度, 里面能滚
      Scroll() {
        this.menuBody()
      }
      .height(this.maxH)
      .scrollable(ScrollDirection.Vertical)
      .align(Alignment.Top)
    } else {
      this.menuBody()
    }

    // ---- 子菜单(Windows Menu.tsx L229-240: side=right, 锚 = 父项 rect, 偏移 6; 悬停父菜单其它行即收) ----
    if (this.subId !== '' && this.subHostKey === '') {
      // LOC-F3l:自己栈里渲染的子菜单也认键盘(← 关自己;→ / Enter 展开的子菜单一开始高亮第一项并拿焦点;关掉后焦点与光标回到它挂的父项)
      AppMenu({
        items: this.subItems(), signalKey: this.signalKey, menuW: this.menuW, originX: this.originX, winW: this.winW,
        focusId: this.focusId === '' ? '' : this.focusId + '-sub', returnFocusId: this.focusId,
        startAtFirst: this.subKeyboard, ownerId: this.subId, escCloses: this.escCloses, onClose: () => { this.subClosedByChild() }
      })
        .position({ x: this.subX(), y: this.subY - Metrics.menuPad })
        .zIndex(201)
    }
    }
    .width(this.widthNow())
    // LOC-F3l:认键盘的菜单容器可获焦(按键沿「焦点 → 父链」冒泡, 所以处理写在容器上);focusId 为空 = 这个宿主没接键盘, 一切照旧
    .id(this.focusId)
    .focusable(this.focusId !== '')
    .onKeyEvent((e: KeyEvent): boolean => { return this.onMenuKey(e) })
    .onFocus(() => { this.menuFocused = true })
    .onBlur(() => { this.menuFocused = false })
  }
}
