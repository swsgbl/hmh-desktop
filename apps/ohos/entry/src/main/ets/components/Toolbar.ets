/**
 * v7 统一工具栏(蓝本 §5.8): 全宽 52 · 玻璃材质 · 贯穿侧栏与检查器上方
 *   O3-2 双端 1:1 对齐(Windows components/Toolbar.tsx 逐项):
 *   [侧栏开关] [新会话 ▾(分裂钮)]  标题 [文档▾] [演示模式] [未配置 Provider…]  ····  ● [状态文字] [状态胶囊] [停止] [🛡] [模型 ⇅] [检查器] [⋯]
 *
 * 设计约束(沿 O1):
 *   - 纯"显示 + 触发": 业务仍由 Index/WorkspacePane 执行; 只发 AppStorage 请求信号:
 *     tbReq = 'sidebar'|'new'|'wsMenu'|'docMenu'|'demo'|'approval'|'model'|'stop'|'inspector'|'more'
 *   - 不用 .overlay(); 菜单/浮层由 Index.ets 以 Stack+position 渲染(§5.6)。
 *   - 数据经 AppStorage 订阅(本平台 @Prop 从父 @State 不同步, 见 FIX-2 坑):
 *     demoMode(bool) · approvalMode(string) · hostState(string: ready/…/off) · runStatus(string) ·
 *     providerCount(number) · currentModel(string)
 */
import { Th, Metrics, Motion } from '../theme/Theme'
import { t } from '../model/I18n'
import { LucideIcon } from './LucideIcon'
import { WinEnv } from '../model/WinEnv'
import { hostStateLabel, runStateLabel, runBusy } from '../model/ToolbarBiz'
import { YieldFullLevel, yieldLevel, inspectorMerged, runningTight, hostLabelShown, titleGroupShown, titleShown, badgeDot, modelRoom, titleMin, BADGE_MIN, TIER_LABEL, TIER_TITLE_OFF } from '../model/ToolbarYield'
import { tipScheduleId, tipHide } from './Tooltip'
import { noteRootDown } from '../model/RootDown'

/** iconBtn @Builder 的参数(多参数 @Builder 必须用对象字面量调用) */
/** pill @Builder 的参数 */
interface PillOpts {
  label: string
  bg: ResourceColor
  fg: ResourceColor
  onTap: () => void
  tip: string   // O3-6 F2 tooltip 文案(Windows <Tip label=…>)
}

interface IconBtnOpts {
  name: string
  key: string
  side: number
  onTap: () => void
  tip: string   // O3-6 F2
  gap?: number  // O3-17: 额外左间距(根 Row space 8 之上补到 Windows .toolbar-trailing gap 12)
  mergedHide?: boolean   // LOC-F3t:并进 ⋯ 菜单的检查器钮(按 ToolbarYield 的规矩隐藏)。判断在 @Builder 里面做 —— 按值传进来的参数不随状态重算(探针包上量到:传 hidden 进去, 拖窄之后检查器钮还在 / 拖宽之后还没回来)
}

@Component
export struct Toolbar {
  @StorageProp('transRev') transRev: number = 0   // O2-e
  @StorageProp('themeRev') themeRev: number = 0
  /** FIX-4: 主题取值出口(方法体内读 this.themeRev → ArkUI 运行时把该属性登记为依赖; themeRev 变 → 此处重算)。
   *  根节点的 .opacity(themeRev) 挂钩不会传给子节点; getter 出口在本平台冷启动即崩(TypeError)——一律方法出口。 */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }
  @StorageProp('sseConnected') sseConnected: boolean = false
  @StorageProp('localeRev') localeRev: number = 0
  @StorageProp('winW') winW: number = 1280   // LOC-F3t:Index 在三栏区的 onAreaChange 里发布;工具栏的宽度只认它(见 vw())
  @StorageProp('demoMode') demoMode: boolean = false
  @StorageProp('approvalMode') approvalMode: string = 'ask'
  @StorageProp('hostState') hostState: string = 'off'
  @StorageProp('runStatus') runStatus: string = ''
  @StorageProp('providerCount') providerCount: number = 0
  @StorageProp('currentModel') currentModel: string = ''
  @StorageProp('activeSessionId') activeSessionId: string = ''
  @StorageProp('wsLoaded') wsLoaded: boolean = false
  @State hover: string = ''
  @State newW: number = 0   // LOC-F3t:新建钮(分裂钮)的实测宽度 —— 算模型钮的上限用
  @State statusW: number = 0   // LOC-F3t:状态行(连接点 / 状态文字 / 运行胶囊 / 停止 / 自动批准)的实测宽度
  // O3-6 F2: 带 tooltip 的控件打 .id('tip-'+key); hover 时 componentUtils.getRectangleById 取锚点
  //          (KaihongOS onAreaChange 的 Area.globalPosition 回 0, 不可用)
  private pendingTip: string = ''   // 悬停中的文案(调度用)
  @State wsName: string = ''   // wsRev 变化时从 AppStorage 读入(工作区名, 无会话时的标题回退)
  @StorageProp('wsRev') @Watch('onWsRev') wsRev: number = 0
  @State sessionTitle: string = ''   // v7 O3-2: Sidebar 经 sessionRev 发布的当前会话名
  // FIX-6: tooltip 随状态现算所需(Windows Toolbar.tsx L85-88/L150/L185; App.tsx L1013/L1023)
  @StorageProp('sbVisible') sbVisible: boolean = true       // Index.sidebarOpen(宽窗)
  @StorageProp('drawerOpen') drawerOpen: boolean = false    // Index.drawerOpen(≤820 抽屉)
  @StorageProp('sbNarrow') sbNarrow: boolean = false        // Index.isNarrow()
  @StorageProp('dockOpen') dockOpen: boolean = true
  @State sessionCwd: string = ''
  @StorageProp('hostVersion') hostVersion: string = ''
  @StorageProp('hostAddr') hostAddr: string = ''
  @StorageProp('hostLastError') hostLastError: string = ''
  @StorageProp('sessionRev') @Watch('onSessionRev') sessionRev: number = 0
  /** O3-12 K: 语言取值出口(方法体内读 this.localeRev → 登记依赖; 冷启动 prefs 就绪后 saveLocale 会 bump localeRev) */
  private locale(): string {
    return this.localeRev >= 0 ? (AppStorage.get<string>('locale') ?? 'zh') : 'zh'
  }

  private onWsRev(): void {
    this.wsName = AppStorage.get<string>('wsName') ?? ''
  }

  private onSessionRev(): void {
    this.sessionTitle = AppStorage.get<string>('sessionTitle') ?? ''
    this.sessionCwd = AppStorage.get<string>('sessionCwd') ?? ''   // FIX-6: 标题 tooltip = 标题 · cwd
  }

  private L(key: string): string {
    return t(key, this.locale() === 'en' ? 'en' : 'zh')
  }

  /** 发请求信号(AppStorage), Index 消费 */
  private fire(kind: string): void {
    AppStorage.setOrCreate('tbReq', kind)
    AppStorage.setOrCreate('tbRev', (AppStorage.get<number>('tbRev') ?? 0) + 1)
  }

  /** O3-6 F2: 悬停进入 → 600ms 后显示 tooltip(Windows TooltipHost.schedule); 离开 → 收起 */
  private tipEnter(key: string, tip: string, h: boolean): void {
    this.hover = h ? key : ''
    if (h && tip !== '') {
      this.pendingTip = tip
      tipScheduleId(tip, 'tip-' + key)
      return
    }
    this.pendingTip = ''
    tipHide()
  }

  /** FIX-6: Windows Toolbar.tsx L85-88 sidebarTip = narrow ? (visible ? closeSidebarDrawer : openSidebarDrawer) : (collapseSidebar/expandSidebar) */
  private tipSidebar(): string {
    if (this.sbNarrow) {
      return this.L(this.drawerOpen ? 'tb.closeDrawer' : 'tb.openDrawer')
    }
    return this.L(this.sbVisible ? 'tb.collapseSidebar' : 'tb.expandSidebar')
  }

  /** Windows L85-87 inspectorTip = dockOpen ? collapseDock : expandDock */
  private tipInspector(): string {
    return this.L(this.dockOpen ? 'tb.collapseDock' : 'tb.expandDock')
  }

  /** Windows L150 新建钮 tip = currentWs ? newInWs(name) : newSession */
  private tipNew(): string {
    if (this.wsLoaded && this.wsName !== '') {
      return this.L('tb.newInWs').replace('{w}', this.wsName)
    }
    return this.L('tb.new')
  }

  /** Windows App.tsx L1013/L1052 hostTip(label, detail): 已连接 = runtimeDetail(版本, 地址) ; 未连接 = 最近错误(可空) */
  private tipHost(): string {
    const label = hostStateLabel(this.hostState, this.locale())
    let detail = ''
    if (this.hostState === 'ready') {
      const v = this.hostVersion !== '' ? this.hostVersion : '?'
      const a = this.hostAddr !== '' ? this.hostAddr : '?'
      detail = this.L('tb.hostDetail').replace('{v}', v).replace('{a}', a)
    } else {
      detail = this.hostLastError
    }
    return detail !== '' ? label + ' · ' + detail : label
  }

  /** Windows App.tsx L1023 titleDetail = [toolbarTitle, cwd].filter(Boolean).join(' · ') */
  private tipTitle(): string {
    const title = this.activeSessionId !== '' && this.sessionTitle !== '' ? this.sessionTitle : (this.wsName !== '' ? this.wsName : this.L('tb.untitled'))
    return this.sessionCwd !== '' ? title + ' · ' + this.sessionCwd : title
  }

  /** 控件被点击 → 先收起 tooltip(Windows window mousedown capture → hide) */
  private tapTip(onTap: () => void): void {
    tipHide()
    onTap()
  }

  /** 36×36 图标按钮壳: LucideIcon 路径图标 + hover 浅底(蓝本 §5.8; 触达区 ≥48 由外层 Row 52 高保证)
   *  注意: 带参 @Builder 直接在 Row 内调用时根节点不参与父测量(宽 0), 必须包一层显式 Row 容器(O1 经验) */
  @Builder
  iconBtn(o: IconBtnOpts) {
    Row() {
      LucideIcon({ name: o.name, side: o.side, color: this.hover === o.key ? this.tc(Th.c.label) : this.tc(Th.c.label2) })
    }
    .width(36)
    .height(36)
    .constraintSize({ minWidth: 36, maxWidth: 36 })
    .justifyContent(FlexAlign.Center)
    .alignItems(VerticalAlign.Center)
    .borderRadius(Metrics.radiusMd)
    .backgroundColor(this.hover === o.key ? this.tc(Th.c.fillTertiary) : Color.Transparent)
    .flexShrink(0)
    .visibility(o.mergedHide === true && this.inspMerged() ? Visibility.None : Visibility.Visible)   // LOC-F3t:并进 ⋯ 菜单的检查器钮不显示(占位也不留);判断写在这里、不写进调用处的参数
    .onClick(() => this.tapTip(o.onTap))
    .onTouch((e: TouchEvent) => { this.btnTouch(e) })   // A4: 按钮区不拖窗(Windows 基准 no-drag)
    .onHover((h: boolean) => { this.tipEnter(o.key, o.tip, h) })
    .id('tip-' + o.key)
    .accessibilityText(o.tip)
    .margin({ left: this.tight() ? 0 : (o.gap === undefined ? 0 : o.gap) })   // LOC-F3t:运行中且窗口窄于 900 时尾随区的组间距 12 → 8(Windows .toolbar-trailing gap);同样写在这里
  }

  /** B10 自动批准徽章(Windows .icon-btn.approval-badge: 橙 shield-alert, hover 橙文字; 点击 → 打开设置) */
  @Builder
  approvalBadge() {
    Row() {
      LucideIcon({ name: 'shield-alert', side: 16, color: this.hover === 'approval' ? this.tc(Th.c.orangeText) : this.tc(Th.c.orange) })
    }
    .width(36)
    .height(36)
    .constraintSize({ minWidth: 36, maxWidth: 36 })
    .justifyContent(FlexAlign.Center)
    .borderRadius(Metrics.radiusMd)
    .backgroundColor(this.hover === 'approval' ? this.tc(Th.c.fillTertiary) : Color.Transparent)
    .flexShrink(0)
    .accessibilityText(this.L('tb.approvalAuto'))   // FIX-3 B10: a11y = Windows title
    .onClick(() => this.tapTip(() => this.fire('approval')))   // FIX-3 B10: → 设置·审批分区(六页签前先开设置并滚到审批; Windows openSettings 默认页)
    .onTouch((e: TouchEvent) => { this.btnTouch(e) })
    .onHover((h: boolean) => { this.tipEnter('approval', this.L('tb.approvalAuto'), h) })
    .id('tip-' + 'approval')
  }

  /** 20×20 文档菜单钮(Windows .doc-menu-btn; 无会话禁用 opacity .4) */
  @Builder
  docBtn() {
    Row() {
      LucideIcon({ name: 'chevron-down', side: 12, color: this.tc(Th.c.label2) })
    }
    .width(20)
    .height(20)
    .borderRadius(6)
    .justifyContent(FlexAlign.Center)
    .alignItems(VerticalAlign.Center)
    .backgroundColor(this.hover === 'doc' && this.activeSessionId !== '' ? this.tc(Th.c.fillTertiary) : Color.Transparent)
    .opacity(this.activeSessionId !== '' ? 1 : 0.4)
    .flexShrink(0)
    .onClick(() => { if (this.activeSessionId !== '') { this.fire('docMenu') } })
    .onTouch((e: TouchEvent) => { this.btnTouch(e) })
    .onHover((h: boolean) => { this.tipEnter('doc', this.activeSessionId !== '' ? this.L('tb.docTitle') : '', h) })
    .id('tip-' + 'doc')
    .accessibilityText(this.activeSessionId !== '' ? this.L('tb.docTitle') : '')
  }

  /** 胶囊(高 controlHSm 22; Windows .guide-pill / .status-chip 共用形状)。单对象参数(@Builder 多标量参数在本平台不可靠) */
  @Builder
  pill(o: PillOpts) {
    Row() {
      Text(o.label)
        .fontSize(Metrics.fontCallout)
        .fontColor(badgeDot(this.vw()) ? Color.Transparent : o.fg)   // LOC-F3t:窗口窄于 800 只留 22 的圆点, 文字透明(Windows app.css)
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
    }
    .height(Metrics.controlHSm)
    .constraintSize({ minWidth: 22, maxWidth: this.pillMaxW() })   // LOC-F3t:Windows .guide-pill min-width 22;只留圆点时就是 22
    .padding({ left: badgeDot(this.vw()) ? 0 : 9, right: badgeDot(this.vw()) ? 0 : 9 })
    .linearGradient(Th.solid(o.bg))
    .borderRadius(Metrics.pillRadius)
    .flexShrink(0)
    .onClick(() => this.tapTip(o.onTap))
    .onTouch((e: TouchEvent) => { this.btnTouch(e) })
    .onHover((h: boolean) => { this.tipEnter('pill-' + o.label, o.tip, h) })
    .id('tip-pill-' + o.label)
    .accessibilityText(o.tip)
  }

  // ---- LOC-F3t 主界面窄窗:规矩与数字都在 model/ToolbarYield.ets(纯函数, 有单测);下面只是把本组件的状态代进去 ----
  /** 窗口宽(内容区):Index 在三栏区的 onAreaChange 里量到、经 AppStorage 'winW' 发布(与工具栏同宽)。
   *  不用工具栏根节点自己的 onAreaChange —— 在本系统上它永远慢一拍, 拖动停下后也不补(2026-12-19 探针包日志:
   *  三栏区收到 …627 609 595, 工具栏根节点只收到 …645 627 609;冷启动时只收到一次宽度 0) */
  private vw(): number {
    return this.winW
  }

  private busy(): boolean {
    return runBusy(this.runStatus)
  }

  private connected(): boolean {
    return this.hostState === 'ready'
  }

  /** 档位(运行中 × 自动批准 × 已连接; Windows Level / FullLevel) */
  private level(): YieldFullLevel {
    return yieldLevel(this.busy(), this.approvalMode === 'auto', this.connected())
  }

  /** 标题区里有没有徽标(演示模式 / 未配置模型服务) */
  private hasBadge(): boolean {
    return this.demoMode || (this.providerCount === 0 && this.connected())
  }

  /** ② 检查器钮并进 ⋯ 菜单(菜单里那一项在 Index.moreItems, 与这里是同一份规矩) */
  private inspMerged(): boolean {
    return inspectorMerged(this.vw(), this.level())
  }

  /** 运行中且窗口窄于 900:标题区与连接状态点让给运行状态, 尾随区的组间距 12 → 8 */
  private tight(): boolean {
    return runningTight(this.vw(), this.busy())
  }

  /** 标题区里的徽标显示与否(运行中收紧时整个让出) */
  private showTitleGroup(): boolean {
    return titleGroupShown(this.vw(), this.busy(), this.hasBadge())
  }

  /** 标题文字与它后面的 ▾ */
  private showTitle(): boolean {
    return titleShown(this.vw(), this.busy())
  }

  /** 连接状态点:运行中收紧且已连接时不显示(状态胶囊里已有圆点);未连接时红点永远留着 */
  private showHostDot(): boolean {
    return !(this.tight() && this.connected())
  }

  /** 未连接的状态文字 */
  private showHostLabel(): boolean {
    return hostLabelShown(this.vw(), this.busy(), this.connected(), this.level())
  }

  /** 模型名(窗口窄于 710 时只留图标) */
  private showModelName(): boolean {
    return this.vw() >= TIER_TITLE_OFF
  }

  /** 标题区的下限 */
  private titleMinW(): number {
    return titleMin(this.vw(), this.busy(), this.hasBadge())
  }

  /** 徽标的上限:只留圆点时就是 22, 否则不限(文字带省略号地收) */
  private pillMaxW(): number {
    return badgeDot(this.vw()) ? BADGE_MIN : 10000
  }

  /**
   * 工具栏上除模型钮之外的宽度 = 内边距 18 + 子项间距(每个 8; 检查器 / 设置 / ⋯ / 模型钮各多 4, 运行中收紧时没有)
   * + 侧栏钮 36 + 新建钮(实测 newW)+ 标题区下限 + 状态行(实测 statusW)+ 检查器钮 36(并进 ⋯ 时没有)+ 设置 36 + ⋯ 36。
   * 模型钮的上限 = 窗口宽 − 它(modelRoomW), 所以只要每一档在 560 起留得下「别的控件 + 48」, 工具栏就不会伸出窗口。
   */
  private modelOthers(): number {
    const insp = this.inspMerged() ? 0 : 36
    const model = this.providerCount > 0 ? 1 : 0
    const n = 6 + model + (insp > 0 ? 1 : 0)
    const extra = this.tight() ? 0 : 4 * (2 + model + (insp > 0 ? 1 : 0))
    return 18 + 8 * (n - 1) + extra + 36 + this.newW + this.titleMinW() + this.statusW + insp + 36 + 36
  }

  /** 模型钮能占的宽度 */
  private modelRoomW(): number {
    return modelRoom(this.vw(), this.modelOthers())
  }
  /** LOC-F3w2:按钮区不拖窗(A4, 照旧把触摸拦在这里);拦下之前先把这次按下报给根 —— 工具栏的按钮在根的 onTouch 之前就把事件截住了,
   *  不报的话重命名框开着时点工具栏上的按钮不会提交 */
  private btnTouch(e: TouchEvent): void {
    if (e.type === TouchType.Down && e.touches.length > 0) {
      noteRootDown(e.touches[0].windowX, e.touches[0].windowY)
    }
    e.stopPropagation()
  }

  build() {
    Row({ space: 8 }) {   // O3-17: Windows .titlebar gap 8(侧栏→新建→标题组→尾随)
      // ===== 前导 =====
      // LOC-F3h:四个图标钮的图标都是默认 16(Windows icons.tsx Icon 的 size 默认 16, .icon-btn 不改尺寸), 描边取 LucideIcon 的默认 1.75(Windows 一律 1.75)
      this.iconBtn({ name: 'panel-left', key: 'sidebar', side: 16, onTap: () => this.fire('sidebar'), tip: this.tipSidebar() })

      // ===== B2 新建会话 = 分裂按钮(Windows .new-session-group: accent 底 高 28 圆角 8;
      //   主钮 padding 0 10 0 9 gap 5 = square-pen + 「新建会话」body 13 medium;
      //   ▾ 宽 22 chevron-down 12, 左缘 0.5 白 30% 分隔; workspaces 未加载时禁用) =====
      Row({ space: 0 }) {
        Row({ space: 5 }) {
          LucideIcon({ name: 'square-pen', side: 16, color: this.tc(Th.c.onAccent) })   // LOC-F3h:Windows .new-session 的图标是默认 16(Toolbar.tsx L154)
          if (this.vw() >= TIER_LABEL) {   // LOC-F3t:Windows app.css max-width 1100 那一档
            Text(this.L('tb.new'))
              .fontSize(Metrics.fontBody)
              .fontWeight(FontWeight.Medium)
              .fontColor(this.tc(Th.c.onAccent))
          }
        }
        .height('100%')
        .padding({ left: this.vw() >= TIER_LABEL ? 9 : 8, right: this.vw() >= TIER_LABEL ? 10 : 8 })
        .justifyContent(FlexAlign.Center)
        .borderRadius({ topLeft: Metrics.radiusMd, bottomLeft: Metrics.radiusMd })
        .onClick(() => this.tapTip(() => this.fire('new')))
        .onTouch((e: TouchEvent) => { this.btnTouch(e) })   // A4: no-drag
        .onHover((h: boolean) => { this.tipEnter('new', this.tipNew(), h) })
        .accessibilityText(this.tipNew())
        .id('tip-' + 'new')
        // ▾ 工作区菜单
        Row() {
          LucideIcon({ name: 'chevron-down', side: 12, color: this.tc(Th.c.onAccent) })
        }
        .width(22)
        .height('100%')
        .justifyContent(FlexAlign.Center)
        .borderRadius({ topRight: Metrics.radiusMd, bottomRight: Metrics.radiusMd })
        .border({ width: { left: 0.5 }, color: this.tc(Th.c.onAccentSep) })
        .linearGradient(Th.solid(this.hover === 'ws' && this.wsLoaded ? this.tc(Th.c.accentActive) : Color.Transparent))
        .opacity(this.wsLoaded ? 1 : 0.4)
        .onClick(() => { if (this.wsLoaded) { this.fire('wsMenu') } })
        .onTouch((e: TouchEvent) => { this.btnTouch(e) })
        .onHover((h: boolean) => { this.tipEnter('ws', this.wsLoaded ? this.L('tb.pickWs') : '', h) })
        .id('tip-ws')   // FIX-6 续做: 缺 id → tipScheduleId 取不到锚点, 「选择工作区」tooltip 从不显示
        .accessibilityText(this.wsLoaded ? this.L('tb.pickWs') : '')
      }
      .height(Metrics.controlH)
      .borderRadius(Metrics.radiusMd)
      .linearGradient(Th.solid(this.tc(Th.c.accent)))
      .flexShrink(0)
      .onAreaChange((_o: Area, n: Area) => { this.newW = Number(n.width) })   // LOC-F3t:新建钮的实测宽度

      // ===== B3/B4 标题组(Windows .toolbar-title-group gap 4): 标题 callout 次要色 省略 + 独立文档菜单 ▾ =====
      Row({ space: 4 }) {
        Text(this.activeSessionId !== '' && this.sessionTitle !== '' ? this.sessionTitle : (this.wsName !== '' ? this.wsName : this.L('tb.untitled')))
          .fontSize(Metrics.fontCallout)
          .fontColor(this.tc(Th.c.label2))
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .flexShrink(1)
          .constraintSize({ minWidth: 24 })   // LOC-F3t:Windows .toolbar-title min-width 24 —— 标题显示出来时不少于 24(再窄整组收起, 不会只剩一个 ▾ 或半个省略号)
          .visibility(this.showTitle() ? Visibility.Visible : Visibility.None)   // LOC-F3t:运行中收紧、或窗口窄于 710 时收起(Windows .toolbar-title display:none)
          .onHover((h: boolean) => { this.tipEnter('title', this.tipTitle(), h) })
          .id('tip-title')
          .accessibilityText(this.tipTitle())
        // B4 文档菜单(无会话禁用);LOC-F3t:包一层 Row 是为了能跟标题一起收起(@Builder 的根节点不能在外面上属性)
        Row() {
          this.docBtn()
        }
        .visibility(this.showTitle() ? Visibility.Visible : Visibility.None)   // LOC-F3t:与标题同时收起(Windows .doc-menu-btn display:none)
        // B5 演示模式徽章(点击 → 连接引导)
        if (this.demoMode && this.showTitleGroup()) {   // LOC-F3t:运行中收紧时标题区整个让给运行状态(徽标也不显示)
          this.pill({ label: this.L('tb.demoBadge'), bg: this.tc(Th.c.fillSecondary), fg: this.tc(Th.c.label2), onTap: () => this.fire('demo'), tip: this.L('tb.demoTip') } as PillOpts)
        }
        // B6 无 Provider 徽章(warn 橙 14%; 仅已连接且非演示)
        if (this.providerCount === 0 && this.hostState === 'ready' && !this.demoMode && this.showTitleGroup()) {   // LOC-F3t:同上
          this.pill({ label: this.L('tb.noProvider'), bg: this.tc(Th.c.orangeFill), fg: this.tc(Th.c.orangeText), onTap: () => this.fire('settings'), tip: this.L('tb.noProvider') } as PillOpts)
        }
      }
      .flexShrink(1)
      .layoutWeight(1)
      .constraintSize({ minWidth: this.titleMinW() })   // LOC-F3t:标题区的下限(Windows .toolbar-title-group min-width 52 / 74;收起时 0 或只剩徽标的 22)。这一组常驻、不设 visibility:它是工具栏里唯一的弹性项(Windows .titlebar-spacer), 收起时只收里面的内容
      .height('100%')
      .alignItems(VerticalAlign.Center)

      // ===== 尾随(Windows .toolbar-trailing gap 12; 全部 flexShrink 0) =====
      // ===== B7 host 状态(Windows .toolbar-status gap 4): 8vp 点, 绿=已连接 / 红=未连接; 仅未连接时显示状态文字 =====
      Row({ space: 4 }) {
        Circle({ width: 8, height: 8 })
          .fill(this.hostState === 'ready' ? this.tc(Th.c.green) : this.tc(Th.c.red))
          .margin({ left: 2, right: 2 })
          .flexShrink(0)
          .onHover((h: boolean) => { this.tipEnter('host', this.tipHost(), h) })
          .visibility(this.showHostDot() ? Visibility.Visible : Visibility.None)   // LOC-F3t:运行中收紧且已连接时不显示(状态胶囊里已有圆点);未连接时红点永远留着
          .id('tip-' + 'host')
          .accessibilityText(this.tipHost())
        if (this.showHostLabel()) {   // LOC-F3t:未连接的状态文字 —— 运行中收紧、或窄到放不下时收起, 红点留下(Windows hostLabelShown)
          Text(hostStateLabel(this.hostState, this.locale()))
            .fontSize(Metrics.fontCallout)
            .fontColor(this.tc(Th.c.label2))
            .maxLines(1)
            .flexShrink(0)
        }
        // B8 运行指示器(仅 busy 态显示; 八态色: 点 = 状态色)
        // FIX-23(会话 3): 条件改 runBusy(Windows App.tsx L955 busy + Toolbar.tsx L189 `p.busy &&`)。
        //   「已完成 / 失败」会保持到切换会话(对齐 Windows), 但工具栏不出胶囊 —— 只有检查器显示「已完成」。
        if (runBusy(this.runStatus)) {
          Row({ space: 6 }) {
            Circle({ width: 6, height: 6 }).fill(this.tc(Th.statusColor(this.runStatus)))
            Text(runStateLabel(this.runStatus, this.locale()))
              .fontSize(Metrics.fontCallout)
              .fontColor(this.runStatus === 'failed' ? this.tc(Th.c.redText) : this.tc(Th.c.label))
          }
          .height(Metrics.controlHSm)
          .padding({ left: 9, right: 9 })
          .backgroundColor(this.tc(Th.c.fillSecondary))
          .borderRadius(Metrics.pillRadius)
          .flexShrink(0)
        }
        // B9 停止 = bordered 小按钮(Windows .btn.sm: Square 12 + 「停止」; ≤1100 只留图标 22 宽)
        // FIX-23(会话 3): 同 B8 用 runBusy(Toolbar.tsx L192 `p.busy &&`); 旧条件会让「已完成」旁一直留着「停止」。
        if (runBusy(this.runStatus)) {
          Row({ space: 4 }) {
            LucideIcon({ name: 'square', side: 12, color: this.tc(Th.c.label) })
            if (this.vw() >= TIER_LABEL) {
              Text(this.L('tb.stop')).fontSize(Metrics.fontCallout).fontColor(this.tc(Th.c.label))
            }
          }
          .height(Metrics.controlHSm)
          .padding({ left: this.vw() >= TIER_LABEL ? 8 : 0, right: this.vw() >= TIER_LABEL ? 8 : 0 })
          .constraintSize({ minWidth: Metrics.controlHSm })
          .justifyContent(FlexAlign.Center)
          .borderRadius(Metrics.radiusSm)
          .border({ width: 1, color: this.tc(Th.c.border) })
          .backgroundColor(this.tc(Th.c.bgElevated))
          .flexShrink(0)
          .onClick(() => this.tapTip(() => this.fire('stop')))
          .onTouch((e: TouchEvent) => { this.btnTouch(e) })
          .onHover((h: boolean) => { this.tipEnter('stop', this.L('tb.stop'), h) })
          .id('tip-' + 'stop')
        }
        // B10 自动批准徽章(橙 shield-alert icon-btn; 点击 → 打开设置)
        if (this.approvalMode === 'auto') {
          this.approvalBadge()
        }
      }
      .flexShrink(0)
      .alignItems(VerticalAlign.Center)
      .onAreaChange((_o: Area, n: Area) => { this.statusW = Number(n.width) })   // LOC-F3t:状态行的实测宽度(不含模型钮 —— 算模型钮的上限用)
      // B11 模型弹出(Windows .topbar-model: 高 28 fill-secondary max 220 = Sparkles 16 + 模型名 + chevrons-up-down 12)
      //   LOC-F2a(Windows WPROV1): providerCount > 0 就渲染且可点(原来 currentModel === '' 不渲染、< 2 不可点 →
      //   全新环境只配了一个 Provider 时选不了它); 没有当前模型时文字 = tb.modelUnset。任何窗宽一致, 删「<1280 只剩图标」
      //   LOC-F3t:挂在根 Row 下、不嵌在状态行里 —— 状态行不收缩, 嵌在里面模型钮就没法让;上限 = 窗口宽 − 别的控件(modelRoomW), 下限 48
      if (this.providerCount > 0) {
        Row({ space: 4 }) {
          LucideIcon({ name: 'sparkles', side: 16, color: this.tc(Th.c.label2) })
          Text(this.currentModel !== '' ? this.currentModel : this.L('tb.modelUnset'))
            .fontSize(Metrics.fontCallout)
            .fontColor(this.tc(Th.c.label))
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .flexShrink(1)
            .visibility(this.showModelName() ? Visibility.Visible : Visibility.None)   // LOC-F3t:窗口窄于 710 时只留图标(Windows .topbar-model .model-name display:none)
          LucideIcon({ name: 'chevrons-up-down', side: 12, color: this.tc(Th.c.label2) })
        }
        .height(Metrics.controlH)
        .constraintSize({ minWidth: 48, maxWidth: this.modelRoomW() })   // LOC-F3t:下限 48(Windows .topbar-model min-width);上限 = 窗口宽 − 别的控件, 再按本档封顶(900 以下 172, 否则 220)
        .padding({ left: 8, right: 8 })
        .backgroundColor(this.hover === 'model' && this.providerCount >= 1 ? this.tc(Th.c.fillPrimary) : this.tc(Th.c.fillSecondary))
        .borderRadius(Metrics.radiusMd)
        .flexShrink(0)
        .margin({ left: this.tight() ? 0 : 4 })   // LOC-F3t:运行中且窗口窄于 900 时尾随区的组间距 12 → 8(Windows .toolbar-trailing gap)
        .opacity(this.providerCount >= 1 ? 1 : 0.4)
        .onClick(() => { if (this.providerCount >= 1) { this.fire('model') } })
        .onTouch((e: TouchEvent) => { this.btnTouch(e) })
        .onHover((h: boolean) => { this.tipEnter('model', this.L('tb.modelMenuTitle'), h) })
        .accessibilityText(this.L('tb.modelMenuTitle'))   // FIX-6: a11y = tip(Windows modelMenuTitle 切换模型 / Switch model)
        .id('tip-' + 'model')
      }
      // ③ 检查器 ④ 设置(Windows Toolbar.tsx L213 settings-btn) ⑤ ⋯
      // LOC-F3t:尾随区放不下时检查器钮并进 ⋯ 菜单(Windows NARROW3:侧栏钮、新建钮、运行胶囊、停止钮、模型钮、设置、⋯ 永远留在工具栏上;
      //   ⋯ 菜单里那一项在 Index.moreItems, 与这里同一份规矩 ToolbarYield.inspectorMerged)
      this.iconBtn({ name: 'panel-right', key: 'inspector', side: 16, onTap: () => this.fire('inspector'), tip: this.tipInspector(), gap: 4, mergedHide: true })
      this.iconBtn({ name: 'settings', key: 'settings', side: 16, onTap: () => this.fire('settings'), tip: this.L('tb.settings'), gap: 4 })
      this.iconBtn({ name: 'ellipsis', key: 'more', side: 16, onTap: () => this.fire('more'), tip: this.L('tb.moreTitle'), gap: 4 })
    }
    .width('100%')   // LOC-F3t:工具栏宽度跟着窗口走 —— 原先钉在第一次量到的宽度上, 窗口变窄时它比父容器宽、被居中, 两头被裁
    .height(Metrics.toolbarH)
    .padding({ left: 8, right: 10 })
    .alignItems(VerticalAlign.Center)
    .backgroundColor(this.tc(Th.glass()))   // O2-e: 工具栏玻璃(蓝本 §5.8; 减少透明度→bgGlassSolid)
    .opacity(this.themeRev  ? 1 : 1)
    .opacity(this.transRev >= 0 ? 1 : 1)   // O2-e: 透明度依赖(Th.glass)
    // A4: 工具栏空白区按下 → 系统接管拖动窗口
    .onTouch((e: TouchEvent) => { if (e.type === TouchType.Down) { WinEnv.startMove() } })
    .border({ width: { bottom: 0.5 }, color: this.tc(Th.c.separator) })
    .id('p-toolbar')   // O3-13 parity: 工具栏区域根
  }

  /** 当前会话名(Index 经 AppStorage 'sessionTitle' 发布) */
  private titleOf(): string {
    return AppStorage.get<string>('sessionTitle') ?? ''
  }
}
