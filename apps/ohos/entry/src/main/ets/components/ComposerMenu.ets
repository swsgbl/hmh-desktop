/**
 * v7 输入区「+」菜单(Windows W3 Composer.tsx 的 attach 菜单 + ui/Menu.tsx, O3-17 对齐):
 *   宽 200 · padding 5 · 行高 Metrics.menuItemH(22) · 图标 16 · 圆角 Metrics.menuRadius · 阴影 md · 无边框 · 出现动画(opacity + spring scale)。
 *   三行: 引用工作区文件(at-sign) / 上传文件(paperclip) / 选择文件夹(folder-plus); 文案走 I18n comp.menuAt / comp.menuUpload / comp.menuFolder。
 *
 * LOC-3J(照 FIX-12(②) 侧栏会话行菜单的先例): 此菜单原画在 Composer 输入卡内部的 Stack 里(.position({x:11,y:-53}).zIndex(200) 只在输入区内部比层级),
 *   页面根层的透明遮罩(zIndex 150)与其它菜单(zIndex 200)都在它上面, 且 Index 的浮层体系里没有它 → 点外面不关、Esc 不关、与 ▾ 菜单 / 命令面板同屏。
 *   现改由 Index 根层渲染(本组件), 开合状态 = AppStorage 'composerMenuOpen'(与其它菜单同一机制: 遮罩 / Esc 层栈 / closeAllLayers),
 *   位置由「+」钮点击时经 TipAnchor.byId('tip-composer-add') 取得后交给 Index。外观一个像素没动: 项仍 [296,544,190,22] / [296,566,190,22] / [296,588,190,22]。
 *   本组件只渲染 + 回调(onPick 拿到 'at' / 'upload' / 'folder'); 先关再执行由 Index 做(与原 Composer 一致)。
 */
import { Th, Metrics, Motion } from '../theme/Theme'
import { t } from '../model/I18n'
import { LucideIcon } from './LucideIcon'
import { MK, MenuKeyContext, menuKeyAction, menuKeyHeldWhileCovered, nextSelectableIndex } from '../model/MenuKeys'
import { focusMenuNode } from './Menu'

/** 「+」菜单动作 id */
const MENU_AT: string = 'at'
const MENU_UPLOAD: string = 'upload'
const MENU_FOLDER: string = 'folder'

/** 菜单行描述(单对象参数: 多标量参数 @Builder 在 ArkTS 需对象字面量调用) */
class ComposerMenuRow {
  id: string = ''
  icon: string = ''
  label: string = ''
}

/** 三行的 id(LOC-F3l:键盘光标按这个顺序移动;三行都能选) */
const ROW_IDS: string[] = [MENU_AT, MENU_UPLOAD, MENU_FOLDER]
/** 三行都能用键盘选中 */
const ROW_SELECTABLE: boolean[] = [true, true, true]

@Component
export struct ComposerMenu {
  /** 文案语言(zh / en) */
  @Prop locale: string = 'zh'
  onPick: (id: string) => void = (id: string) => {}
  @StorageProp('themeRev') themeRev: number = 0
  @State menuHover: string = ''
  /** LOC-F3l:键盘光标(在 ROW_IDS 里的下标);-1 = 还没有。高亮沿用 menuHover 这一个状态(鼠标与键盘共用, Windows 的 active 只有一个) */
  private kbIndex: number = -1
  /** LOC-F3l:是不是认键盘(容器可获焦);宿主接线了才认 */
  @Prop keyboard: boolean = false
  /** LOC-F3l:关掉时把焦点还给哪个节点(「+」钮);空 = 不管(焦点回到根容器, 与以前一样) */
  @Prop returnFocusId: string = ''
  /** LOC-F3l:没有光标的时候按 Enter → 请宿主关掉本菜单(Windows:焦点还在触发钮上时按 Enter = 收起) */
  onClose: () => void = () => {}
  /** 容器此刻有没有焦点(关掉时只在焦点还在菜单里的时候才把它还给「+」钮) */
  private menuFocused: boolean = false
  /** LOC-F3l:命令面板 / 快捷键面板盖在上面的时候 = true, 菜单里移动 / 选中的键拦住不动(与 AppMenu 同理) */
  @StorageProp('menuKbCovered') menuKbCovered: boolean = false
  /** LOC-F3l:打开的时候「全局快捷键一并关掉全部浮层」发生过几次;关掉的时候数变了就不把焦点还给「+」钮(与 AppMenu 同理) */
  private openedCloseAll: number = 0

  /** FIX-4: 主题取值出口(方法体内读 this.themeRev → 运行时把该属性登记为依赖; getter 出口在本平台冷启动即崩) */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }

  aboutToAppear(): void {
    this.openedCloseAll = AppStorage.get<number>('menuKbCloseAll') ?? 0
    if (this.keyboard) {
      setTimeout(() => { focusMenuNode('p-menu-composer') }, 30)
    }
  }

  aboutToDisappear(): void {
    // 被全局快捷键一并关掉的时候(数变了)不还焦点:那时要拿焦点的是那个快捷键自己打开的东西
    if (this.keyboard && this.menuFocused && this.returnFocusId !== '' && (AppStorage.get<number>('menuKbCloseAll') ?? 0) === this.openedCloseAll) {
      const back = this.returnFocusId
      // 就在消失的这一下还(与 AppMenu 同理):同一帧里别的层自己要焦点时, 它们的请求排在后面、后到先得
      focusMenuNode(back)
    }
  }

  /** LOC-F3l(Windows ui/Menu.tsx onKeyDown;这个菜单没有子菜单, ← → 在这里没有动作、但照样拦下)。返回 true = 菜单处理了这个键 */
  private onMenuKey(e: KeyEvent): boolean {
    if (e.type !== KeyType.Down) {
      return false
    }
    const ctx = new MenuKeyContext()
    ctx.cursor = this.kbIndex
    ctx.cursorHasSub = false
    ctx.isSub = false
    ctx.escCloses = false
    const act = menuKeyAction(e.keyCode, ctx)
    // 命令面板 / 快捷键面板盖在上面:移动 / 选中的键拦住不动(与 AppMenu 同理)
    if (this.menuKbCovered && menuKeyHeldWhileCovered(act)) {
      return true
    }
    if (act === 'down') {
      this.moveCursor(nextSelectableIndex(ROW_SELECTABLE, this.kbIndex, 1))
    } else if (act === 'up') {
      this.moveCursor(nextSelectableIndex(ROW_SELECTABLE, this.kbIndex, -1))
    } else if (act === 'home') {
      this.moveCursor(nextSelectableIndex(ROW_SELECTABLE, -1, 1))
    } else if (act === 'end') {
      this.moveCursor(nextSelectableIndex(ROW_SELECTABLE, -1, -1))
    } else if (act === 'enter') {
      if (this.kbIndex >= 0 && this.kbIndex < ROW_IDS.length) {
        this.onPick(ROW_IDS[this.kbIndex])
      } else {
        this.onClose()
      }
    }
    return act !== 'none'
  }

  /** 光标移到第 index 行:高亮跟着走 */
  private moveCursor(index: number): void {
    if (index < 0 || index >= ROW_IDS.length) {
      return
    }
    this.kbIndex = index
    this.menuHover = ROW_IDS[index]
  }

  private L(key: string): string {
    return t(key, this.locale === 'en' ? 'en' : 'zh')
  }

  build() {
    Column({ space: 0 }) {
      this.menuRow({ id: MENU_AT, icon: 'at-sign', label: this.L('comp.menuAt') } as ComposerMenuRow)
      this.menuRow({ id: MENU_UPLOAD, icon: 'paperclip', label: this.L('comp.menuUpload') } as ComposerMenuRow)
      this.menuRow({ id: MENU_FOLDER, icon: 'folder-plus', label: this.L('comp.menuFolder') } as ComposerMenuRow)
    }
    .width(200)
    .padding(5)
    .backgroundColor(this.tc(Th.c.bgElevated))
    .borderRadius(Metrics.menuRadius)
    // O3-17: 去 .border(0.5) —— 同 Menu.ets(ArkUI 取整 1px 占尺寸 → 项 188 对 Windows 190)
    .shadow({ radius: Th.shadow('md').radius, color: Th.shadow('md').color, offsetX: 0, offsetY: Th.shadow('md').offsetY } as ShadowOptions)
    .id('p-menu-composer')   // O3-13 parity: 输入区「+」菜单
    .focusable(this.keyboard)   // LOC-F3l:认键盘的菜单容器可获焦(按键沿「焦点 → 父链」冒泡, 所以处理写在容器上)
    .onKeyEvent((e: KeyEvent): boolean => { return this.onMenuKey(e) })
    .onFocus(() => { this.menuFocused = true })
    .onBlur(() => { this.menuFocused = false })
    .transition(TransitionEffect.OPACITY.combine(TransitionEffect.scale({ x: Motion.springScale, y: Motion.springScale }))
      .animation({ duration: Th.dur(Motion.fast), curve: Motion.easeSpring }))
  }

  @Builder
  menuRow(r: ComposerMenuRow) {
    Row({ space: 7 }) {   // LOC-F3h:Windows ui.css L18-21 .menu-item gap 7(原先是 8)
      LucideIcon({ name: r.icon, side: 16, color: this.tc(this.menuHover === r.id ? Th.c.onAccent : Th.c.label2) })   // O3-17: 同 AppMenu 行(高 22); LOC-F3h: Windows ui.css L27 .menu-icon 16、label-secondary; LOC-F3k: 悬停行白(与「更多」菜单同组令牌)
      Text(r.label)
        .fontSize(Metrics.fontBody)
        .fontColor(this.tc(this.menuHover === r.id ? Th.c.onAccent : Th.c.label))   // LOC-F3k: 悬停行白
        .layoutWeight(1)
        .maxLines(1)
    }
    .width('100%')
    .height(Metrics.menuItemH)
    .padding({ left: 8, right: 8 })
    .borderRadius(Metrics.menuItemRadius)
    // LOC-F3k: 悬停行与其它菜单一致 —— accent 底白字(Windows 的「+」菜单与更多菜单共用 ui/Menu.tsx,.menu-item.is-active)
    .linearGradient(Th.solid(this.menuHover === r.id ? this.tc(Th.c.accent) : Color.Transparent))
    .onHover((h: boolean) => {
      this.menuHover = h ? r.id : ''
      if (h) {
        this.kbIndex = ROW_IDS.indexOf(r.id)   // LOC-F3l:鼠标进了哪一行, 键盘光标就跟到哪一行(Windows onMouseEnter → setActive(i))
      }
    })
    .onClick(() => {
      this.onPick(r.id)
    })
  }
}
