/**
 * v7 右栏 Dock(蓝本 §5.10 检查器): 图标页签条 + 分组单元格主体
 *   页头(高 40, 玻璃): 7 个图标按钮 28×24(总览/文件/变更/证据/日志/远程/仓库), 选中 = 实心图标 + accent 浅染胶囊;
 *     页签名走 accessibilityText(蓝本: tooltip/aria-label 给页签名, 文字页签不再挤不下)
 *   主体: bgGrouped 底 + bgGroupedCell 白圆角 10 单元格, 键 callout 12 label2 左 / 值 body 13 右对齐(路径 ID mono + 省略)
 *   宽度: 由父级(Index)决定 —— 本组件不再写死 360(O1b "窄窗页签被截 27px" 根因: 300 容器塞 360 内容)
 *   数据逻辑(refreshState / store listener / 2s 轮询 / serverRev @Watch)原样保留(v3 棒2/棒3 的竞态修复不回退)
 */
import { hilog } from '@kit.PerformanceAnalysisKit'
import { AppStore, StoreListener } from '../model/AppStore'
import { t } from '../model/I18n'
import { Th, Metrics } from '../theme/Theme'
import { StateObj, LogRow } from '../model/Types'
import { guardState } from '../model/Guards'
import { LucideIcon } from '../components/LucideIcon'
import { tipScheduleId, tipHide } from '../components/Tooltip'
import { GroupCell, GroupHeading, GroupHairline, KvRow, LogsCell } from '../components/GroupCell'
import { DiffPane } from '../components/DiffPane'
import { EvidencePane } from '../components/EvidencePane'
import { RemotePane } from '../components/RemotePane'
import { RepoPane } from '../components/RepoPane'
import { FilesPane } from '../components/FilesPane'
import { dockTabs, DockTabDef } from '../model/DockFiles'
import { runStateLabel } from '../model/ToolbarBiz'
import { DOCK_TAB_IDS } from '../model/Cmdk'   // O3-13 parity: 页签 id(overview/files/…)= 结构导出区域后缀

/** 检查器页签定义 = Windows DOCK_TABS(Inspector.tsx L20-28), 见 model/DockFiles.ets */
const DOCK_TABS: DockTabDef[] = dockTabs()

@Component
export struct DockPane {
  @StorageProp('transRev') transRev: number = 0   // O2-e
  @StorageProp('themeRev') themeRev: number = 0
  /** FIX-4: 主题取值出口(方法体内读 this.themeRev → ArkUI 运行时把该属性登记为依赖; themeRev 变 → 此处重算)。
   *  根节点的 .opacity(themeRev) 挂钩不会传给子节点; getter 出口在本平台冷启动即崩(TypeError)——一律方法出口。 */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }
  @State locale: string = 'zh'
  @State tab: number = 0
  @State scrolled: boolean = false   // O3-4 D0: 主体上滚后页签条下沿发丝线(Windows .dock-tabs.scrolled)
  @State tabHover: number = -1
  // O3-6 F2: 页签 tooltip 锚点 = componentUtils.getRectangleById('tip-dock-'+idx)
  @StorageProp('wsLoaded') wsLoaded: boolean = false
  private scroller: Scroller = new Scroller()
  @State logs: LogRow[] = []
  @State st: StateObj | null = null
  @State sseOn: boolean = false
  @StorageProp('localeRev') @Watch('onLocaleRev') localeRev: number = 0
  @StorageProp('chatRev') chatRev: number = 0
  @StorageProp('sseConnected') sseConnected: boolean = false
  @StorageProp('serverRev') @Watch('onServerRev') serverRev: number = 0
  /** LOC-F1: 模式行依赖(AppStore initPrefs / enterDemo / exitDemo / saveConfig 发布 demoMode)。
   *  此前 modeLabel() 读 store.isDemo() —— 普通方法, 不是 ArkUI 依赖: 向导采用本机内核(baseUrl 由 '' 变非空)后 GroupCell 里的
   *  「模式」行不重绘, 一直显示 fake(host / 版本行随 st 重绘是对的)。与 Toolbar 的 demoMode @StorageProp 同源同机制。 */
  @StorageProp('demoMode') demoMode: boolean = false
  /** O3-4 审查①: 会话数 = 侧栏已加载列表长度(Sidebar 发布), 与 Windows sessions.length 同源 */
  @StorageProp('sessCount') sessCount: number = 0
  /** FIX-7: 「当前会话」= 客户端 activeId(Windows Inspector.tsx L142 读 p.activeSession), 由 Sidebar.publishTitle 发布;
   *  此前读服务端 st.activeSessionId → 新建会话后仍显示旧会话 id(与 Windows 不一致)。 */
  @StorageProp('activeSessionId') activeSessionId: string = ''
  /** FIX-17 ③: 检查器「运行状态」与工具栏同源(Windows App.tsx L1024 runLabel = statusLabel(runStatus));
   *  runStatus 由 WorkspacePane.publishTb 发布(waiting_approval / running / failed / ''=空闲) */
  @StorageProp('runStatus') runStatus: string = ''
  /** 同源刷新信号: Sidebar.publishTitle 在 activeId 变化时 +1(仅 DiffPane 消费; Evidence/Remote 不随会话重拉) */
  @StorageProp('sessionRev') sessionRev: number = 0
  /** O3-5: 切页签 +1 → Diff/Remote 重拉(Windows 切页签即刷), Evidence 仅首次 */
  @State paneRev: number = 0
  /** O3-7: 外部切页签请求(命令面板 tab:<id> / ⋯ 菜单「远程」); Windows setDockTab(id) 直写 */
  @StorageProp('dockTabReq') @Watch('onTabReq') dockTabReq: string = ''
  @Prop panelW: number = Metrics.dockW
  @Prop winH: number = 644   // FIX-38: 三栏区实高(Index winH); 视口高 = winH + 工具栏
  @Prop winW: number = 1160   // FIX-38: 窗口内容区宽(菜单钳位按窗口不按面板)
  private store: AppStore = AppStore.get()
  private storeL: StoreListener | null = null
  private pollTimer: number | null = null

  /** O3-12 K: localeRev 变化 → 重读 AppStorage */
  private onLocaleRev(): void {
    this.locale = AppStorage.get<string>('locale') ?? this.store.locale
  }

  aboutToAppear(): void {
    this.locale = AppStorage.get<string>('locale') ?? this.store.locale
    this.logs = AppStore.get().chat.logs
    this.st = AppStore.get().serverState
    this.sseOn = AppStore.get().sseConnected
    this.refreshState()
    setTimeout(() => { this.refreshState() }, 1500)
    this.storeL = {
      onChatState: (st2: import('../model/Types').ChatState) => {
        this.logs = st2.logs
      },
      onServerState: (s: StateObj | null) => {
        this.st = s
      },
      onSseStatus: (c: boolean, _m: string) => {
        this.sseOn = c
      }
    }
    if (this.storeL !== null) {
      AppStore.get().setListener(this.storeL)
    }
    // v4 收尾:AppStorage 跨线程嫌疑绕行——2s 轮询直读 store(与 @StorageProp 双保险)
    this.pollTimer = setInterval(() => {
      const s = AppStore.get().serverState
      const c = AppStore.get().sseConnected
      if (s !== this.st) { this.st = s }
      if (c !== this.sseOn) { this.sseOn = c }
    }, 2000)
  }

  aboutToDisappear(): void {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
    if (this.storeL !== null) {
      AppStore.get().removeListener(this.storeL)
    }
  }

  /** O3-7: 页签 id → 下标(与 DOCK_TAB_IDS / dockTabs() 同序), 等价页签点击 */
  private onTabReq(): void {
    const ids: string[] = ['overview', 'files', 'diff', 'evidence', 'logs', 'remote', 'repos']
    const req = this.dockTabReq
    if (typeof req !== 'string') { return }
    const i = ids.indexOf(req)
    if (i < 0) { return }
    tipHide()
    this.tab = i
    this.paneRev++
    this.scrolled = false
    try { this.scroller.scrollTo({ xOffset: 0, yOffset: 0 }) } catch (e) { /* 忽略 */ }
  }

  private L(key: string): string {
    return t(key, this.locale === 'en' ? 'en' : 'zh')
  }

  /** serverRev 变化(hello/state 帧/refreshState 归仓)时重读 store.serverState。
   *  LOC-F1: null 也采用 —— AppStore.exitDemo 清 serverState 后发一次 serverRev, 这里要把演示态残留的 st 一并清掉
   *  (此前 null 不采用 → 退演示后总览短暂仍显示假宿主的 host / 版本行, 直到真实 state 帧到达)。 */
  onServerRev(): void {
    const s = AppStore.get().serverState
    this.st = s
  }

  private async refreshState(): Promise<void> {
    try {
      const resp = await this.store.api().getJson<Object>('/api/state')
      const guarded = guardState(resp as Object)
      if (guarded !== null) {
        this.st = guarded
        this.store.adoptServerState(guarded)
      }
    } catch (e) {
      // Bootstrap token 就绪竞态: 3s 后重试一次
      hilog.info(0xD002200, 'hmh', 'refreshState failed: %{public}s', (e as Error).message)
      setTimeout(() => { this.refreshState() }, 3000)
    }
  }

  /** 7 页签无障碍名 = Windows aria-label(D[t.label]): 总览 / 文件 / 变更 / 证据 / 日志 / 远程 / 仓库 */
  private tabLabel(idx: number): string {
    return this.L(DOCK_TABS[idx].labelKey)
  }

  /** host 状态值(Windows hostBadge L989-997: ready → 已连接; OHOS 无 hostState 机 → st!==null 即已连接) */
  private hostLabel(): string {
    return this.st !== null ? this.L('status.connected') : this.L('tb.hostOff')
  }

  /** 模式(Windows state.mode 'fake'|'real'; OHOS: 连内核 real / 演示 fake)。
   *  LOC-F1: 读 this.demoMode(@StorageProp, AppStore 按 isDemo() 发布)→ 属性登记为依赖, 进 / 退演示都重绘。 */
  private modeLabel(): string {
    const d: boolean = this.demoMode === true
    return d ? 'fake' : 'real'
  }

  // ================= 页头: 图标页签条(高 40, 玻璃) =================
  // ================= D0 页签条(高 40, 玻璃; ui.css .icon-tab: 命中 36×36 / 胶囊 28×24 / 选中 accent-fill; 无折叠钮) =================
  @Builder
  tabsBar() {
    Row({ space: 0 }) {
      ForEach(DOCK_TABS, (d: DockTabDef, idx: number) => {
        Row() {
          Row() {
            LucideIcon({ name: d.icon, side: 16, color: this.tab === idx ? this.tc(Th.c.label) : this.tc(Th.c.label2), selected: this.tab === idx && d.filled })   // LOC-F3h:Windows ui/controls.tsx L101 filled={on && t.filled}(检查器 DOCK_TABS 里 files 一项 filled: true)
          }
          .width(28)
          .height(24)
          .justifyContent(FlexAlign.Center)
          .alignItems(VerticalAlign.Center)
          .borderRadius(6)
          .linearGradient(Th.solid(this.tab === idx ? this.tc(Th.c.accentFill) : Color.Transparent))
        }
        .width(36)
        .height(36)
        .justifyContent(FlexAlign.Center)
        .alignItems(VerticalAlign.Center)
        .borderRadius(Metrics.radiusMd)
        .backgroundColor(this.tabHover === idx ? this.tc(Th.c.fillTertiary) : Color.Transparent)
        .accessibilityText(this.tabLabel(idx))
        .id('tip-dock-' + idx)
        .onHover((h: boolean) => {
          this.tabHover = h ? idx : -1
          // O3-6 F2: 页签 tooltip(Windows .icon-tab title = 页签名; TooltipHost 600ms 延迟)
          if (h) {
            tipScheduleId(this.tabLabel(idx), 'tip-dock-' + idx)
          } else {
            tipHide()
          }
        })
        .onClick(() => {
          tipHide()
          this.tab = idx
          this.paneRev++
          this.scrolled = false
          this.scroller.scrollTo({ xOffset: 0, yOffset: 0 })
        })
      }, (d: DockTabDef) => d.icon)
    }
    .width('100%')
    .height(40)
    .padding({ left: 8, right: 8 })
    .alignItems(VerticalAlign.Center)
    .backgroundColor(this.tc(Th.c.bgGlassSolid))   // O3-4 审查③: Windows .dock-tabs = --hmh-bg-glass-solid(浅 #EBEBF0 / 深 #29292B, 不透明底色带)
    .border({ width: { bottom: this.scrolled ? 0.5 : 0 }, color: this.tc(Th.c.separator) })   // 滚动边缘发丝线
    .opacity(this.themeRev >= 0 ? 1 : 1)   // 主题依赖
    .id('p-inspector-tabs')   // O3-13 parity: 检查器页签条
  }

  // ================= D2 总览(Windows OverviewPane L131-148): 组「运行时」3 行 + 组「会话」3 行 + note; 无 model/provider/ws/DIAG 行 =================
  @Builder
  overviewBody(themeRev: number) {
    Column({ space: 14 }) {
      Column({ space: 6 }) {
        GroupHeading({ text: this.L('dock.groupRuntime') })
        GroupCell({ content: () => { this.cellRt() } })
      }
      .width('100%')
      .flexShrink(0)
      Column({ space: 6 }) {
        GroupHeading({ text: this.L('dock.groupSession') })
        GroupCell({ content: () => { this.cellSess() } })
      }
      .width('100%')
      .flexShrink(0)
      Text(this.L('dock.overviewNote'))
        .fontSize(Metrics.fontCallout)
        .fontColor(this.tc(Th.c.label2))
        .lineHeight(18)
        .width('100%')
        .padding({ left: 4, right: 4 })
    }
    .width('100%')
  }

  @Builder
  cellRt() {
    KvRow({ k: this.L('dock.hostState'), v: this.hostLabel(), mono: false })
    GroupHairline()
    KvRow({ k: this.L('dock.rtVer'), v: this.st !== null && this.st.daemonVersion !== '' ? this.st.daemonVersion : this.L('dock.noData'), mono: false })
    GroupHairline()
    KvRow({ k: this.L('dock.mode'), v: this.modeLabel(), mono: false })
  }

  @Builder
  cellSess() {
    KvRow({ k: this.L('dock.sessCount'), v: (typeof this.sessCount === 'number' ? this.sessCount : 0).toString(), mono: false })
    GroupHairline()
    KvRow({ k: this.L('dock.currentSession'), v: this.activeSessionId !== '' ? this.activeSessionId : this.L('dock.none'), mono: true, copyable: this.activeSessionId !== '' })
    GroupHairline()
    KvRow({ k: this.L('dock.runState'), v: this.runLabel(), mono: false })
  }

  /** FIX-17 ③: Windows `runLabel = runStatus === null ? null : statusLabel(runStatus)`; 空串 = 空闲 */
  private runLabel(): string {
    const rs = typeof this.runStatus === 'string' ? this.runStatus : ''
    return rs !== '' ? runStateLabel(rs, this.locale) : this.L('status.idle')
  }

  /** FIX-7: 变更/日志/差异页签的 sid 与「当前会话」同源(客户端 activeId) */
  private activeSid(): string {
    return typeof this.activeSessionId === 'string' ? this.activeSessionId : ''
  }

  private daemonVer(): string {
    return this.st !== null && this.st !== undefined && typeof this.st.daemonVersion === 'string' ? this.st.daemonVersion : ''
  }

  // ================= 主体 =================

  @Builder
  logsBody(themeRev: number) {   // O3-5 D6 = Windows LogsPane L255-271: 组「日志」+ 头「运行日志(runtime line 流,最近 200 条)」+ 行
    Column({ space: 6 }) {
      GroupHeading({ text: this.L('dock.groupLogs') })
      GroupCell({ content: () => { this.logsCell() } })
    }
    .width('100%')
    .flexShrink(0)
  }

  @Builder
  logsCell() {
    Column({ space: 0 }) {
      Text(this.L('dock.logsHead'))   // .fs-preview-head(panels.css L45: padding 0 4px; callout 12/15 — FIX-39)
        .fontSize(Metrics.fontCallout)
        .lineHeight(Metrics.calloutLH)
        .fontColor(this.tc(Th.c.label2))
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .width('100%')
        .padding({ left: 4, right: 4 })
      LogsCell({ lines: this.logs, emptyText: this.L('dock.logsEmpty') })
        // Windows .logs-list: overflow-y auto, max-height min(42vh, 460px) — 验证机窗高 800 → 336
        .constraintSize({ maxHeight: 336 })
    }
    .width('100%')
  }

  build() {
    Column({ space: 0 }) {
      this.tabsBar()

      Scroll(this.scroller) {
        Column({ space: 14 }) {
          if (this.tab === 0) {
            this.overviewBody(this.themeRev)
          } else if (this.tab === 1) {
            FilesPane({ hostReady: this.st !== null, wsLoaded: this.wsLoaded, winW: this.winW, winH: this.winH + Metrics.toolbarH }).width('100%')   // O3-4 D3; FIX-38 视口 = winW × (winH+toolbarH)
          } else if (this.tab === 2) {
            DiffPane({ hostReady: this.st !== null, sessionId: this.activeSid(), rev: this.sessionRev }).width('100%')   // O3-5 D4
          } else if (this.tab === 3) {
            EvidencePane({ hostReady: this.st !== null, rev: this.paneRev }).width('100%')   // O3-5 D5
          } else if (this.tab === 4) {
            this.logsBody(this.themeRev)   // O3-5 D6
          } else if (this.tab === 5) {
            RemotePane({ hostReady: this.st !== null, version: this.daemonVer(), rev: this.paneRev }).width('100%')   // O3-5 D7(无自启行, D-4)
          } else {
            RepoPane().width('100%')   // O3-5 D8(说明性空状态, D-5)
          }
        }
        .padding(Metrics.dockBodyPad)
        .width('100%')
        .alignItems(HorizontalAlign.Start)
        .id('p-inspector-' + DOCK_TAB_IDS[this.tab])   // O3-13 parity: 检查器当前页签内容
      }
      .layoutWeight(1)
      .width('100%')
      .align(Alignment.Top)   // O2-d: 内容短于视口时顶对齐(缺省 Center 导致"总览"上方大块空白)
      .scrollBar(BarState.Auto)
      .onScroll((_x: number, _y: number) => {   // O3-4 D0: 上滚 >1 → 页签条下沿发丝线(onDidScroll 3 参含枚举类型让转换器崩)
        const top = this.scroller.currentOffset().yOffset
        this.scrolled = top > 1
      })
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.tc(Th.c.bgGrouped))
    .alignItems(HorizontalAlign.Start)
    .opacity(this.themeRev >= 0 ? 1 : 1)   // 主题依赖
    .id('p-inspector')   // O3-13 parity: 检查器区域根(含页签条 + 当前页签)
  }
}
