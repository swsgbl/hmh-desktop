/**
 * v7 O3-3 C5/C6: 侧栏会话行(独立组件)。Windows 基准 Sidebar.tsx SessionRowView L217-267 + app.css L240-263。
 *   独立 @Component 而非 @Builder: 本平台无参/带参 @Builder 不随父 @State(hoverId/activeId/pinned)变化重新执行,
 *   悬停钮与时间位切换必须在组件自身 build() 内响应(任务书 §平台坑)。
 *   行首置顶星 12 / 标题 / 右侧时间 YYYY-MM-DD HH:MM(footnote 次要色; 选中 = onAccent 80%); 运行中 → 12 旋转圈占时间位;
 *   hover → 时间隐藏, 4 个 22×22 操作钮: ① star ② download ③ archive ④ trash(悬停红)。
 *   FIX-29: 结构同 Windows .session-row > .session-item(190 宽, 底色/悬停底色只盖它) + 尾部 52 常驻(4 .session-export 平时 12 透明占位, 不吃触摸,
 *   hover/长按后 22×22 可见 → 尾部 92, 行按钮 150, 钮 x 167/190/213/236, 同 Windows app.css L257)。外层只定位 + 悬停/长按探测, 不画底色。
 *   @Prop 在 update 周期可能读成 undefined: 所有 .length/.trim()/[0] 前守卫。
 */
import { SessionRow, rowTime } from '../model/SessionList'
import { Th, Metrics, Motion } from '../theme/Theme'
import { t } from '../model/I18n'
import { LucideIcon } from './LucideIcon'
import { tipHover, tipHide } from './Tooltip'
import { pressInside } from '../model/RootDown'

export interface RowCtx { id: string; x: number; y: number }

@Component
export struct SessionRowItem {
  @Prop row: SessionRow = new SessionRow()
  @Prop active: boolean = false
  @Prop pinned: boolean = false
  @Prop running: boolean = false
  @Prop @Watch('onRenaming') renaming: boolean = false
  @Prop winActive: boolean = true
  @Prop locale: string = 'zh'
  @Prop renameInitial: string = ''
// LOC-3 缺陷 3: 行标题/时间改为原始类型 @Prop(与 active/pinned/running 同类)。@Prop row 是对象, 在按键(id)复用的 ForEach 里
//   重命名后新对象不回灌(工具栏标题已变、行标题不变, 2026-12-09 实机) → Windows React 直接重渲染, 两端行为须一致。
@Prop titleText: string = ''
@Prop timeLabel: string = ''
  onOpen: (id: string) => void = (_id: string): void => {}
  onPin: (id: string) => void = (_id: string): void => {}
  onExport: (id: string) => void = (_id: string): void => {}
  onArchive: (id: string) => void = (_id: string): void => {}
  onTrash: (id: string) => void = (_id: string): void => {}
  onRename: (id: string, title: string) => void = (_id: string, _t: string): void => {}
  onCancelRename: () => void = (): void => {}
  onContext: (id: string, x: number, y: number) => void = (_id: string, _x: number, _y: number): void => {}
  @State hovered: boolean = false
  @State btnHeld: string = ''
  @State held: boolean = false   // FIX-29: 长按后保持操作钮可见(KaihongOS 无 hover 时取证用)
  @State renameText: string = ''
  private renameCtl: TextInputController = new TextInputController()   // LOC-F3w:打开即拿焦点并全选(Windows RenameInput 的 focus + select)
  private renameDone: boolean = false   // LOC-F3w:回车 / OK / 失焦 / Esc / × 只生效一次(Windows RenameInput 的 done.current)
  private renameSelected: boolean = false   // LOC-F3w2:全选只在打开后第一次获焦时做(Windows RenameInput 挂载时 select 一次)
  private renamePressX: number = -1   // LOC-F3w2:最近一次落在本行重命名框里的按下(窗口坐标;还没按下过是 -1)
  private renamePressY: number = -1
  @StorageProp('themeRev') themeRev: number = 0
  @StorageProp('transRev') transRev: number = 0
  @StorageProp('rootDownRev') @Watch('onRootDown') rootDownRev: number = 0   // LOC-F3w2:首页根节点上每一次按下的序号(见 onRootDown)
  @StorageProp('rootDownX') rootDownX: number = -1   // LOC-F3w2:那一次按下的窗口坐标
  @StorageProp('rootDownY') rootDownY: number = -1
  private hasRow: boolean = false

  aboutToAppear(): void {
    this.hasRow = true
    this.renameText = this.renameInitial
  }

  /** FIX-4 probe A: method outlet (reads this.themeRev at runtime) */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }

  private title(): string {
    return this.titleText
  }

  private rowId(): string {
    const r = this.row
    return (r !== undefined && r !== null && r.id !== undefined) ? r.id : ''
  }

  /** LOC-3Tb: 行内悬停钮的 tooltip 锚点 id(每行每个钮唯一) */
  private tipId(kind: string): string {
    return 'tip-row-' + this.rowId() + '-' + kind
  }

  private timeText(): string {
    return this.timeLabel
  }

  /** 词条(与 Sidebar.L 同构) */
  private tr(key: string): string {
    return t(key, this.locale === 'en' ? 'en' : 'zh')
  }

  // ---------- 回调包装(build 内直接调用函数型字段会被 ArkTS 判为 possibly undefined) ----------
  private fireOpen(): void { this.onOpen(this.rowId()) }
  private firePin(): void { this.onPin(this.rowId()) }
  private fireExport(): void { this.onExport(this.rowId()) }
  private fireArchive(): void { this.onArchive(this.rowId()) }
  private fireTrash(): void { this.onTrash(this.rowId()) }
  /** LOC-F3w(Windows RenameInput 的 commit):回车 / OK / 失焦三条路只提交一次 */
  private fireRename(): void {
    if (this.renameDone) { return }
    this.renameDone = true
    this.onRename(this.rowId(), this.renameText)
  }

  /** LOC-F3w(Windows RenameInput 的 Esc):同样只走一次 */
  private fireCancelRename(): void {
    if (this.renameDone) { return }
    this.renameDone = true
    this.onCancelRename()
  }

  /** LOC-F3w(Windows RenameInput 每次挂载 defaultValue = 当前的名字):进入重命名时文字回到当前的名字、闸复位
   *  —— 改前 renameText 只在 aboutToAppear 抄一次, 点 × 取消后再打开是上一次打到一半的字(取证机实测) */
  private onRenaming(): void {
    if (this.renaming) {
      this.renameText = this.renameInitial
      this.renameDone = false
      this.renameSelected = false
      this.renamePressX = -1
      this.renamePressY = -1
    }
  }

  /** LOC-F3w(Windows useEffect: focus):输入框出现后拿焦点。defaultFocus(true) 对后插入的节点不生效(2026-12-13 实测),
   *  与选择器同一个做法:等 30ms 渲染挂上后再请求, 没拿到隔 30ms 再试。全选在拿到焦点的那一刻做(renameFocused) */
  private focusRename(): void {
    setTimeout((): void => { this.focusRenameTry(0) }, 30)
  }

  /** 请求一次焦点;没拿到(节点还没挂上)最多再试 5 次;已经不在重命名了就不试。
   *  LOC-F3w2:这里不再全选 —— 紧跟 requestFocus 调 setTextSelection 时焦点还没落稳, 全选留不住(取证机实测, 包 af3c9ab) */
  private focusRenameTry(done: number): void {
    if (!this.renaming) { return }
    if (!focusControl.requestFocus('sb-rename')) {
      if (done < 5) { setTimeout((): void => { this.focusRenameTry(done + 1) }, 30) }
    }
  }

  /** LOC-F3w2(Windows RenameInput 挂载时的 select):拿到焦点就全选, 只在打开后第一次获焦时做 */
  private renameFocused(): void {
    if (!this.renaming || this.renameSelected) { return }
    this.renameSelected = true
    const n = this.renameText.length
    if (n > 0) { try { this.renameCtl.setTextSelection(0, n) } catch (e) { /* 忽略 */ } }
  }

  /** LOC-F3w2:落在重命名框里的按下(触摸)记下窗口坐标 */
  private renameRowTouch(e: TouchEvent): void {
    if (e.type !== TouchType.Down || e.touches.length === 0) { return }
    this.renamePressX = e.touches[0].windowX
    this.renamePressY = e.touches[0].windowY
  }

  /** LOC-F3w2:同上, 鼠标左键按下 */
  private renameRowMouse(e: MouseEvent): void {
    if (e.button !== MouseButton.Left || e.action !== MouseAction.Press) { return }
    this.renamePressX = e.windowX
    this.renamePressY = e.windowY
  }

  /** LOC-F3w2(Windows:点到别处 → 输入框失焦 → onBlur 提交):这个平台上触摸别处 TextInput 不失焦(取证机实测),
   *  改由首页根节点把每一次按下发过来(pages/Index.ets 的 rootTouch / rootMouse, 序号每按一次加一)。
   *  推迟到这一轮事件之后再看:根与框谁先收到不定, 放行时两边的坐标都记全了 */
  private onRootDown(): void {
    if (!this.renaming) { return }
    setTimeout((): void => { this.rootDownCheck() }, 0)
  }

  /** 根上报了一次按下:这次按下不在本行重命名框里 → 走失焦提交那一条;在框里(框里那次按下与根报的这一次坐标相同)就不动 */
  private rootDownCheck(): void {
    if (!this.renaming) { return }
    if (!pressInside(this.renamePressX, this.renamePressY, this.rootDownX, this.rootDownY)) { this.blurCommit() }
  }

  /** LOC-F3w(Windows onBlur → commit):失焦提交。推迟到这一轮事件之后 —— 点 × 时失焦可能比 × 的按下先到,
   *  × 把闸关上之后这里就不会提交 */
  private blurCommit(): void {
    setTimeout((): void => { this.fireRename() }, 0)
  }

  /** LOC-F3w:Esc 在 TextInput 有焦点时不冒泡(侧栏搜索框同样本地消费)→ 取消重命名;别的键不拦 */
  private renameKey(e: KeyEvent): boolean {
    if (e.type === KeyType.Down && e.keyCode === 2070) {
      this.fireCancelRename()
      return true
    }
    return false
  }

  /** LOC-F3w:× 按下就取消(不等抬起);之后的失焦提交被闸挡住 */
  private cancelTouch(e: TouchEvent): void {
    if (e.type === TouchType.Down) { this.fireCancelRename() }
  }
  private fireContext(x: number, y: number): void { this.onContext(this.rowId(), x, y) }
  private fireCloseContext(): void { this.onContext('', 0, 0) }

  build() {
      Column({ space: 0 }) {
        Row({ space: 0 }) {               // FIX-29: .session-row(x=16, 宽 242 = 190 行按钮 + 52 尾部操作区)
        Row({ space: 6 }) {               // .session-item(flex:1 = 190 宽, 底色只盖这一层)
          if ((this.pinned) && !(this.running && !(this.hovered))) {
            Row() { LucideIcon({ name: 'star', side: 12, color: this.active ? (this.winActive ? this.tc(Th.c.onAccent) : this.tc(Th.c.label)) : this.tc(Th.c.label2), selected: true }) }   // LOC-F3h:Windows app.css L252 .session-row.active .session-pin { color: inherit } —— 跟标题同色(聚焦 = 白 / 失焦 = label;原先失焦时是 label2, 活的应用上量到的是黑)
              .width(12)
              .height(12)
              .flexShrink(0)
              .justifyContent(FlexAlign.Center)
          }
          Text(this.title())
            .fontSize(Metrics.fontBody)
            .fontColor(this.tc((this.active) ? (this.winActive ? this.tc(Th.c.onAccent) : this.tc(Th.c.label)) : this.tc(Th.c.label)))
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .layoutWeight(1)
          // 右侧槽: hover → 4 钮; 否则 → 运行圈 | 时间(footnote 次要色, 选中 = onAccent 80%)
          // FIX-29: 尾部操作区常驻 52(见下方), 行按钮恒 190; hover/长按 → 时间隐藏、尾部钮显现
          if (this.hovered || this.held) {
            // 悬停/长按态: 时间隐藏(Windows .session-row:hover .session-time { display:none }), 尾部钮接管
          } else if (this.running) {
            // 12vp 旋转指示器(占时间位; Windows .session-running-dot border 2px accent, 0.8s steps(8))
            Row() { LucideIcon({ name: 'loader-circle', side: 12, color: this.active ? (this.winActive ? this.tc(Th.c.onAccent) : this.tc(Th.c.label)) : this.tc(Th.c.accent), strokeWidth: 2 }) }
              .width(12)
              .height(12)
              .flexShrink(0)
              .justifyContent(FlexAlign.Center)
              .rotate({ angle: 360 })
              .animation({ duration: 800, curve: Curve.Linear, iterations: -1 })
          } else if (this.timeText() !== '') {
            Text(this.timeLabel)
              .fontSize(Metrics.fontFootnote)
              .fontColor(this.active ? (this.winActive ? this.tc(Th.c.onAccent) : this.tc(Th.c.label2)) : this.tc(Th.c.label2))
              .opacity((this.active) && this.winActive ? 0.8 : 1)
              .flexShrink(0)
          }
        }
        // ---- .session-item(行按钮): flex:1 → 190 宽; 底色/悬停底色只盖这一层 ----
        .layoutWeight(1)
        .height('100%')
        .padding({ left: 6, right: 8 })   // 右侧 8(Windows POL1b .session-item padding 0 8px 0 6px):时间不贴着选中块的右缘
        .borderRadius(Metrics.radiusSm)
        .linearGradient(Th.solid(this.active ? (this.winActive ? this.tc(Th.c.selection) : this.tc(Th.c.selectionUnfocused)) : ((this.hovered) ? this.tc(Th.c.fillTertiary) : Color.Transparent)))
        .opacity(this.themeRev >= 0 ? 1 : 1)
        .opacity(this.transRev >= 0 ? 1 : 1)
        .opacity(this.winActive ? 1 : 1)   // A12: 失焦依赖挂钩(选中行底/字色随 winActive 重绘)
        .animation({ duration: Th.dur(Motion.fast), curve: Motion.ease })
        .alignItems(VerticalAlign.Center)
        .accessibilityText(this.tr('side.openAria').replace('{t}', this.title()))
        .onClick((): void => { this.fireOpen() })
        // v7 O3-7 C10: 行可获焦, Enter / 空格 打开(Windows 行 focus 后 keydown Enter/Space → open)
        .focusable(true)
        .onKeyEvent((e: KeyEvent): boolean => {
          if (e.type !== KeyType.Down) { return false }
          if (e.keyCode === 2054 || e.keyCode === 2050) { this.fireOpen(); return true }
          return false
        })
        // 长按(触屏)→ 上下文菜单(等价入口保留)
        .gesture(LongPressGesture({ repeat: false, duration: 500 })
          .onAction((e: GestureEvent): void => {
            // O3-17 等监督者定: GestureEvent 无 windowX/Y, FingerInfo 只有 globalDisplayX/Y(屏幕坐标, 需减窗口偏移)
            //   → 长按仍用固定点 (120,120); Windows onContextMenu 用真实触点 e.clientX/Y(右键 onMouse 路径已是真实坐标)
            this.held = true; this.fireContext(120, 120)
          }))
        // ---- 尾部操作区(FIX-29): 平时 52 = 1 + 4×12 + 3×1 → 行按钮 190; hover/长按 92 = 1 + 4×22 + 3×1 → 行按钮 150
        //      (Windows app.css L255-258: .session-export width:0 → :hover width:22; 时间 display:none)
        Row({ space: 1 }) {
          // .pin
          Row() {
            if (this.btnHeld === this.rowId() + ':pin') {
              LucideIcon({ name: 'star', side: 12, color: (this.active) && this.winActive ? this.tc(Th.c.onAccent) : this.tc(Th.c.label), selected: true })
            } else {
              LucideIcon({ name: 'star', side: 12, color: this.active ? this.tc(Th.c.label) : this.tc(Th.c.label2), selected: (this.pinned) })   // LOC-F3h:Windows app.css L261 .session-row.active .session-export { color: inherit } —— 继承的是 .session-row 的 label(不随窗口聚焦变;原先失焦时是 label2)
            }
          }
            .width((this.hovered || this.held) ? 22 : 12).height(22).borderRadius(5).justifyContent(FlexAlign.Center).flexShrink(0)
            .opacity((this.hovered || this.held) ? 1 : 0)
            .backgroundColor(this.btnHeld === this.rowId() + ':pin' ? ((this.active) && this.winActive ? '#33ffffff' : this.tc(Th.c.fillPrimary)) : Color.Transparent)
            .id(this.tipId('pin'))
            .accessibilityText((this.pinned) ? this.tr('side.unpinTitle') : this.tr('side.pinTitle'))
            .onClick(() => { tipHide(); this.firePin() })
            .onHover((h: boolean) => { this.btnHeld = h ? this.rowId() + ':pin' : ''; tipHover(this.tipId('pin'), (this.pinned) ? this.tr('side.unpinTitle') : this.tr('side.pinTip'), h) })
          // .export
          Row() {
            if (this.btnHeld === this.rowId() + ':export') {
              LucideIcon({ name: 'download', side: 12, color: (this.active) && this.winActive ? this.tc(Th.c.onAccent) : this.tc(Th.c.label) })
            } else {
              LucideIcon({ name: 'download', side: 12, color: this.active ? this.tc(Th.c.label) : this.tc(Th.c.label2) })   // LOC-F3h:同「置顶」钮(app.css L261)
            }
          }
            .width((this.hovered || this.held) ? 22 : 12).height(22).borderRadius(5).justifyContent(FlexAlign.Center).flexShrink(0)
            .opacity((this.hovered || this.held) ? 1 : 0)
            .backgroundColor(this.btnHeld === this.rowId() + ':export' ? ((this.active) && this.winActive ? '#33ffffff' : this.tc(Th.c.fillPrimary)) : Color.Transparent)
            .id(this.tipId('export'))
            .accessibilityText(this.tr('side.exportTitle'))
            .onClick(() => { tipHide(); this.fireExport() })
            .onHover((h: boolean) => { this.btnHeld = h ? this.rowId() + ':export' : ''; tipHover(this.tipId('export'), this.tr('side.exportTitle'), h) })
          // .archive
          Row() {
            if (this.btnHeld === this.rowId() + ':archive') {
              LucideIcon({ name: 'archive', side: 12, color: (this.active) && this.winActive ? this.tc(Th.c.onAccent) : this.tc(Th.c.label) })
            } else {
              LucideIcon({ name: 'archive', side: 12, color: this.active ? this.tc(Th.c.label) : this.tc(Th.c.label2) })   // LOC-F3h:同「置顶」钮(app.css L261)
            }
          }
            .width((this.hovered || this.held) ? 22 : 12).height(22).borderRadius(5).justifyContent(FlexAlign.Center).flexShrink(0)
            .opacity((this.hovered || this.held) ? 1 : 0)
            .backgroundColor(this.btnHeld === this.rowId() + ':archive' ? ((this.active) && this.winActive ? '#33ffffff' : this.tc(Th.c.fillPrimary)) : Color.Transparent)
            .id(this.tipId('archive'))
            .accessibilityText(this.tr('side.archiveTitle'))
            .onClick(() => { tipHide(); this.fireArchive() })
            .onHover((h: boolean) => { this.btnHeld = h ? this.rowId() + ':archive' : ''; tipHover(this.tipId('archive'), this.tr('side.archiveTitle'), h) })
          // .delete
          Row() {
            if (this.btnHeld === this.rowId() + ':delete') {
              LucideIcon({ name: 'trash', side: 12, color: (this.active) && this.winActive ? this.tc(Th.c.onAccent) : this.tc(Th.c.redText) })
            } else {
              LucideIcon({ name: 'trash', side: 12, color: this.active ? this.tc(Th.c.label) : this.tc(Th.c.label2) })   // LOC-F3h:同「置顶」钮(app.css L261)
            }
          }
            .width((this.hovered || this.held) ? 22 : 12).height(22).borderRadius(5).justifyContent(FlexAlign.Center).flexShrink(0)
            .opacity((this.hovered || this.held) ? 1 : 0)
            .backgroundColor(this.btnHeld === this.rowId() + ':delete' ? ((this.active) && this.winActive ? '#b3000000' : Color.Transparent) : Color.Transparent)
            .id(this.tipId('delete'))
            .accessibilityText(this.tr('side.trashTitle'))
            .onClick(() => { tipHide(); this.fireTrash() })
            .onHover((h: boolean) => { this.btnHeld = h ? this.rowId() + ':delete' : ''; tipHover(this.tipId('delete'), this.tr('side.trashTitle'), h) })
        }
        .width((this.hovered || this.held) ? 92 : 52)
        .height(22)
        .padding({ left: 1 })
        .flexShrink(0)
        .alignItems(VerticalAlign.Center)
        .hitTestBehavior((this.hovered || this.held) ? HitTestMode.Default : HitTestMode.None)
        .opacity(this.themeRev >= 0 ? 1 : 1)
        }
        // ---- .session-row 外层: 高 28, margin-left 10, 不画底色; 悬停/长按探测在这里 ----
        .width('calc(100% - 10px)')
        // LOC-F3w(Windows .session-row 里 renaming ? <RenameInput/> : 行内容):重命名时原行不渲染(None 不占位), 重命名那一行顶在原行的位置
        .visibility(this.renaming ? Visibility.None : Visibility.Visible)
        .height(Metrics.listRowH)
        // FIX-33: = Windows app.css L241 .session-row { margin-left: 10 }(列表内边距 6 + 10 → 行按钮 x 16)。
        // 此前 8+12 却量到 x 17, 真因是外层 Column 默认 alignItems Center 把 242+12 > 248 的行整体居中了 → Sidebar 内层 Column 已改 alignItems(Start)
        .margin({ left: 10 })
        .borderRadius(Metrics.radiusSm)
        .alignItems(VerticalAlign.Center)
        .opacity(this.themeRev >= 0 ? 1 : 1)
        .opacity(this.winActive ? 1 : 1)
        .onHover((hv: boolean) => { this.hovered = hv; if (!hv) { this.btnHeld = ''; this.held = false } })
        // 右键(鼠标)→ 上下文菜单(Windows onContextMenu → pointBox(e.clientX, e.clientY))
        .onMouse((e: MouseEvent): void => {
          if (e.button === MouseButton.Right) {
            this.fireContext(e.windowX, e.windowY)   // FIX-12(①): 窗口坐标(原 e.x/e.y 是行内相对坐标)
          } else {
            this.fireCloseContext()
          }
        })

      // ---- 行内重命名(LOC-F3w:对齐 Windows 的 RenameInput —— 打开即拿焦点并全选、回车 / OK / 失焦提交、Esc / × 取消、只生效一次;
      //      取代这一行:原行不渲染, 这一行落在原行的位置;输入框字号 13、外面一圈 3px 的强调色填充。OK / × 是触屏用的, Windows 没有) ----
      if (this.renaming) {
        Row({ space: 6 }) {
          TextInput({ text: this.renameText, placeholder: this.tr('side.renamePh'), controller: this.renameCtl })
            .id('sb-rename')
            .fontSize(Metrics.fontBody)   // LOC-F3w:Windows .session-rename 的 font = --hmh-text-body(13);原先是 fontSubhead(11)
            .fontColor(this.tc(Th.c.label))
            .backgroundColor(this.tc(Th.c.bgElevated))
            .border({ width: 1, color: this.tc(Th.c.accent) })
            .outline({ width: 3, color: this.tc(Th.c.accentFill) })   // LOC-F3w:Windows box-shadow 外面那圈 3px(与输入卡 / 搜索框同一个做法)
            .borderRadius(Metrics.radiusSm)
            .height(22)
            .margin({ left: 1 })   // LOC-F3w:Windows .session-rename 的 margin-left 1
            .padding({ top: 0, bottom: 0, left: 6, right: 6 })   // LOC-F3p:上下显式写 0(省略时这个平台的默认值很大,高度不足 32 的输入框文字会被上下裁掉);横向 = Windows .session-rename 的 padding: 0 6px
            .layoutWeight(1)
            .maxLength(120)   // LOC-F3w:Windows maxLength={120}(提交时 Sidebar.doRename 还会再截一次)
            .onChange((v: string) => { this.renameText = v })
            .enterKeyType(EnterKeyType.Done)
            .onSubmit((): void => { this.fireRename() })
            .onKeyEvent((e: KeyEvent): boolean => this.renameKey(e))
            .onFocus((): void => { this.renameFocused() })   // LOC-F3w2:全选在拿到焦点的那一刻做
            .onBlur((): void => { this.blurCommit() })
            .onAppear((): void => { this.focusRename() })
            .accessibilityText(this.tr('side.renameAria').replace('{t}', this.title()))
          Text('OK')
            .fontSize(Metrics.fontSubhead)
            .fontColor(this.tc(Th.c.accent))
            .padding(4)
            .onClick((_e: ClickEvent): void => { this.fireRename() })
          Row() { LucideIcon({ name: 'x', side: 16, color: this.tc(Th.c.label3) }) }   // LOC-F3h:尺寸只取 Windows 有的那几种(关闭类图标 16); 这个钮本身 Windows 没有, 记给对照表
            .padding(4)
            .onTouch((e: TouchEvent): void => { this.cancelTouch(e) })
            .onClick((_e: ClickEvent): void => { this.fireCancelRename() })
        }
        .width('calc(100% - 10px)')   // LOC-F3w:= 原行的几何(高 28、左缘 10), 所以它顶在原行的位置
        .height(Metrics.listRowH)
        .margin({ left: 10 })
        .alignItems(VerticalAlign.Center)
        .id('sb-rename-row')   // LOC-F3w2:对照与取证时找这一行
        .onTouch((e: TouchEvent): void => { this.renameRowTouch(e) })
        .onMouse((e: MouseEvent): void => { this.renameRowMouse(e) })
      }
    }
    .width('100%')
  }
}
