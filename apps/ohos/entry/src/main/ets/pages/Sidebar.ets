/**
 * v3 左栏 Sidebar(264px,1:1 复刻 .sidebar):
 *   sidebar-head(新建会话▾ / 搜索 / 状态过滤)
 *   workspace-bar(工作区切换条)
 *   session-list(工作区分组 ▸ 组头+会话行+★收藏+运行点)
 * 数据与逻辑全部复用 v2 SessionsPage 的 listBody(搬运,不删逻辑)
 */
import { AppStore } from '../model/AppStore'
import { isLocalKernelUrl, pickDirectoryPath, addWorkspaceByPath } from '../model/PickDir'
import { guardSessionsResp, shouldRefetchOnHost, adoptRefresh, adoptAppend, adoptStaleError } from '../model/Guards'
import { SessionInfo, WorkspacesResp, WorkspaceInfo, WsUseReq } from '../model/Types'
import { AppMenu, MenuItem, MENU_REMOVE_PREFIX } from '../components/Menu'
import { MotionSpinner } from '../components/MotionSpinner'
import { SessionRow, SessionGroup, groupKey, applyFilter, groupByWorkspace, toggleGroup, wsGroupName, rowTime, wsMenuEntries, withLocalPlaceholder, sessCount, wsRemoveErrorKey, withNewSessionRow, withSessionTitle, withRenameTitles } from '../model/SessionList'
import { whereOfPath } from '../model/DockFiles'
import { RenameOutcome } from '../model/RenameDefer'
import { ROOT_DOWN_X, ROOT_DOWN_Y, pressInside } from '../model/RootDown'
import { t } from '../model/I18n'
import { Th, Metrics, Motion } from '../theme/Theme'
import { LucideIcon } from '../components/LucideIcon'
import { tipScheduleId, tipHover, tipHide } from '../components/Tooltip'
import { SessionRowItem } from '../components/SessionRowItem'
import { moveListCursor, KEY } from '../model/Cmdk'
import { exportSessionMarkdown, exportToastText } from '../model/ExportBiz'
import { toast } from '../components/Toast'

import { ApiError, toApiError } from '../net/ApiClient'

@Component
export struct Sidebar {
  @StorageProp('transRev') transRev: number = 0   // O2-e: 减少透明度依赖
  @Link @Watch('onActiveChanged') activeId: string   // v7 O3-2: 会话切换 → 发布 sessionTitle 给工具栏标题
  @StorageProp('themeRev') themeRev: number = 0
  /** FIX-4: 主题取值出口(方法体内读 this.themeRev → ArkUI 运行时把该属性登记为依赖; themeRev 变 → 此处重算)。
   *  根节点的 .opacity(themeRev) 挂钩不会传给子节点; getter 出口在本平台冷启动即崩(TypeError)——一律方法出口。 */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }
  @StorageProp('winActive') winActive: boolean = true   // v7 A12: 窗口失焦 → 选中行未强调灰底黑字(Windows 基准 index.ts 1479-1536 blur → inactive selection)
  @Prop drawerW: number = 0   // v7 A9: 抽屉模式宽(280 / 82vw), 由 Index 传入; 0 = 常态三栏 264
  /** O3-7 C1/C10: Index 根容器快捷键信号('focus' Ctrl+F / 'esc' / 'up' / 'down' / 'open') */
  @Link keyReq: string
  @Link @Watch('onKeyReq') keyRev: number
  private searchCtl: TextInputController = new TextInputController()
  // O3-6 F2: 过滤钮 tooltip 锚点 = componentUtils.getRectangleById('tip-sb-filter')
  @State sessions: SessionInfo[] = []
  @State loading: boolean = false
  @State errMsg: string = ''
  /** FIX-35: 刷新序号 —— 每次刷新领递增号, 只有最新一次可以写 sessions / errMsg / loading(旧请求晚到不写回红字条) */
  private refreshSeq: number = 0
  @State filter: string = 'all'
  @State pinned: Set<string> = new Set<string>()
  @State collapsed: Set<string> = new Set<string>()
  @State nextCursor: string = ''
  @State locale: string = 'zh'
  @State @Watch('onSearchChanged') search: string = ''
  /** LOC-F3g:搜索框有没有焦点(Windows app.css L130 .search-field input:focus:bg-elevated + accent 描边 + 外圈 3px accent-fill) */
  @State searchFocus: boolean = false
  /** LOC-3Tb: 指针正停在清除搜索钮上。钮嵌在搜索框里, 悬停进入事件先子后父 —— 父(搜索框)据此不盖掉子的提示 */
  private clearHeld: boolean = false
  @State wsData: WorkspacesResp = { current: '', items: [] } as WorkspacesResp
  /** FIX-12(①): 侧栏工作区菜单与行菜单同因(渲染在 Sidebar 内 → 右缘 370 > 侧栏 264 被中栏盖住), 改由 Index 顶层渲染;
   *  开合状态走 AppStorage 双向绑定, 选中仍走 wsSideReq + menuRev → onSideMenuPick */
  @StorageLink('sideWsOpen') wsMenuOpen: boolean = false
  @State menuForId: string = ''
  @State renameForId: string = ''
  @State renameText: string = ''
  @State btnHeld: string = ''   // v7 O3-3 C6: 悬停钮按下高亮(id:action)
  @State groupHeld: string = ''  // v7 O3-3 C4: 分组头 hover
  @StorageProp('localeRev') @Watch('onLocaleRev') localeRev: number = 0
  /** FIX-15: 连接状态上升沿 → 重拉会话 + 工作区(Windows App.tsx L342-344 / L939-943 useEffect([hostState]))。
   *  AppStore.notifySse 已在写 hostState = ready / off; 保存地址重连 / 向导就绪都经 startSse → onOpen → ready。
   *  初值不触发 @Watch, aboutToAppear 已拉过一次 → lastHostState 记初值防止重复; 同值重写(openSession 重开 SSE)不重拉。 */
  @StorageProp('hostState') @Watch('onHostState') hostState: string = 'off'
  /** FIX-14: 进演示模式 → 重拉(aboutToAppear 可能早于 enterDemo 拉到真实列表; hostState 同值不触发 onHostState) */
  @StorageProp('demoRev') @Watch('onDemoRev') demoRev: number = 0
  private lastHostState: string = ''
  @StorageProp('menuRev') @Watch('onSideMenuPick') menuRev: number = 0
  /** v7 O3-3: 侧栏工作区菜单选中项(AppMenu 写 wsSideReq; 与工具栏 wsItemsForMenu 同一数据结构) */
  @StorageProp('wsSideReq') wsSideReq: string = ''
  // v7 O3-2: 工具栏 ▾ 工作区菜单(由 Index 渲染)选中 → 这里执行切换(与侧栏 ws 菜单同 doUseWs)
  @StorageProp('wsUseReq') wsUseReq: string = ''
  @StorageProp('wsUseRev') @Watch('onWsUse') wsUseRev: number = 0
  /** POL3: 工作区行尾「移除」叉(工具栏 ▾ / 文件页的菜单发 wsRemoveReq; 侧栏自己的菜单直接调 doRemoveWs)→ 这里执行 */
  @StorageProp('wsRemoveReq') wsRemoveReq: string = ''
  @StorageProp('wsRemoveRev') @Watch('onWsRemove') wsRemoveRev: number = 0
  /** LOC-3 D-14: 中栏「+」选择文件夹添加了工作区 → 重拉工作区列表(Windows refreshWorkspaces) */
  @StorageProp('wsReloadRev') @Watch('onWsReload') wsReloadRev: number = 0
  // v7 O3-2 B4: 工具栏标题旁文档菜单(重命名/导出/归档)作用于当前会话 → 复用本组件既有执行链
  @StorageProp('tbDocRev') @Watch('onTbDoc') tbDocRev: number = 0
  /** LOC-F3v: 改名的覆盖表变了(AppStore.notifyRename)→ 重发标题(行与占位行的名字经 buildRows 走覆盖表) */
  @StorageProp('renameRev') @Watch('onRenameRev') renameRev: number = 0
  @State filterMenuOpen: boolean = false
  /** LOC-F3l:根容器「全局快捷键一并关掉全部浮层」的计数;变了 = 这个菜单也该收起(它不在根容器的层栈里, 所以自己听) */
  @StorageProp('menuKbCloseAll') @Watch('onCloseAllReq') closeAllRev: number = 0
  /** LOC-F3w3:根上报了一次按下(窗口坐标在 rootDownX / rootDownY)→ 搜索框拿着焦点时对一下, 点到框外就让它退出编辑态 */
  @StorageProp('rootDownRev') @Watch('onSearchRootDown') rootDownRev: number = 0
  /** LOC-F3w3:落在搜索框里的那一次按下(窗口坐标;还没按下过 = 负数)。根上报的按下与它对得上(横竖都差不过 3px)就是「点在框里」 */
  private searchPressX: number = -1
  private searchPressY: number = -1
  /** LOC-F3w3:没拿着焦点时来了 Ctrl+F —— 等拿到焦点那一刻再全选(见 searchFocusAndSelect) */
  private searchSelectOnFocus: boolean = false
  /** POL5(model/FocusHandoff.ets):Index 打开对话框(命令面板 / 快捷键面板 / 设置)时把 'inputHandoffRev' 加一 →
   *  搜索框退出编辑态, 把焦点让出来(控制器的 stopEditing, 同点到框外让输入框失焦的那条路);焦点回不回来由 Index 按 'sbSearchFocused' 决定。 */
  @StorageProp('inputHandoffRev') @Watch('onInputHandoff') handoffRev: number = 0
  @State ctxForId: string = ''
  @State ctxX: number = 0
  @State ctxY: number = 0
  @State hoverId: string = ''
  private store: AppStore = AppStore.get()
  private scroller: Scroller = new Scroller()

  /** O3-12 K: localeRev 变化 → 重读 AppStorage */
  private onLocaleRev(): void {
    this.locale = AppStorage.get<string>('locale') ?? this.store.locale
  }

  /** LOC-3Tb: 搜索清空时清除钮随之销毁, 收不到离开事件 → 复位悬停标记并收起提示(否则搜索框的提示从此不显示) */
  private onSearchChanged(): void {
    if (this.search === '') { this.clearHeld = false; tipHide() }
  }

  aboutToAppear(): void {
    this.lastHostState = this.hostState
    this.locale = AppStorage.get<string>('locale') ?? this.store.locale
    this.pinned = new Set<string>(this.store.pinned)
    this.collapsed = new Set<string>(this.store.collapsedGroups)
    this.refresh()
    this.refreshWs()
  }

  private L(key: string): string {
    return t(key, this.locale === 'en' ? 'en' : 'zh')
  }

  /** v7 O3-2: activeId 变化 → 发布工具栏标题(当前会话名; Windows toolbarTitle)
   *  LOC-3I: 变成一个 'web-' 本地 id 且 this.sessions 里没有它 → 先把这行插进会话数组(Windows App.tsx L538-540 newSession 的
   *  setSessions([...]))。此前占位行只在 buildRows() 渲染期合成、随 activeId 走: 发完消息切到别的会话后这行整行消失,
   *  而服务端那次 refresh() 拉回的列表里还没有它。所有 'web-' id 都出自 Index.newSessionLayer → @Watch 是唯一必经入口。 */
  private onActiveChanged(): void {
    if (this.activeId.startsWith('web-')) {
      this.sessions = withNewSessionRow(this.sessions, this.activeId, this.L('side.newTitle'), this.currentWsPath(), new Date().toISOString())
    }
    this.publishTitle()
  }

  /** FIX-15: hostState 变化 → 上升沿(off→ready)才重拉; 已 ready 再写 ready 不重复拉 */
  private onDemoRev(): void {
    this.refresh()
    this.refreshWs()
  }

  private onHostState(): void {
    const next: string = typeof this.hostState === 'string' ? this.hostState : 'off'
    if (!shouldRefetchOnHost(this.lastHostState, next)) {
      this.lastHostState = next
      return
    }
    this.lastHostState = next
    this.refresh()
    this.refreshWs()
  }

  /** FIX-21: 会话数 = 侧栏实际显示的行数 = 服务端列表 + 当前本地占位行(Windows newSession 把占位会话插进 sessions,
   *  Inspector sessionCount={sessions.length} 与分组头 g.items.length 永远同数;这里按同一规则数)。
   *  调用点 publishTitle 覆盖三种时机: activeId 变化(占位出现 / 消失)、列表刷新、工作区刷新。 */
  private publishCount(): void {
    const list = Array.isArray(this.sessions) ? this.sessions : []
    const ids: string[] = []
    for (let k = 0; k < list.length; k++) { ids.push(list[k].id) }
    AppStorage.setOrCreate('sessCount', sessCount(list.length, this.activeId ?? '', ids))
  }

  /** 会话名回退链: title → task 前 40 → id 前 12(Windows toolbarTitle 同构, 见 tests/toolbar-biz toolbarTitle) */
  private publishTitle(): void {
    this.publishCount()
    AppStorage.setOrCreate('activeSessionId', this.activeId)
    const title = this.titleOf(this.activeId)
    AppStorage.setOrCreate('sessionTitle', title)
    AppStorage.setOrCreate('sessionCwd', this.cwdOf(this.activeId))   // FIX-6: 标题 tooltip = 标题 · cwd(Windows App.tsx L1023)
    AppStorage.setOrCreate('sessionRev', (AppStorage.get<number>('sessionRev') ?? 0) + 1)
  }


  /** LOC-F3v: renameRev 一动就重发标题 */
  private onRenameRev(): void {
    this.publishTitle()
  }

  /** v7 O3-2 B4: 工具栏文档菜单(对当前会话): rename → 行内重命名; export / archive → 既有方法 */
  private onTbDoc(): void {
    const id = AppStorage.get<string>('tbDocForId') ?? ''
    const act = AppStorage.get<string>('tbDocAct') ?? ''
    if (id === '') {
      return
    }
    if (act === 'rename') {
      this.renameForId = id
      this.renameText = this.titleOf(id)
    } else if (act === 'export') {
      this.doExport(id)
    } else if (act === 'archive') {
      this.doArchive(id)
    }
  }

  /** LOC-F3l:全局快捷键(Ctrl+F / Ctrl+N …)一并关掉全部浮层时, 这个菜单也收起(Windows closeAllLayers) */
  private onCloseAllReq(): void {
    if (this.filterMenuOpen) {
      this.filterMenuOpen = false
    }
  }

  /** v7 O3-2: 工具栏 ▾ 工作区菜单选中项 */
  private onWsUse(): void {
    const id = this.wsUseReq
    if (id !== '' && id !== this.wsData.current) {
      this.doUseWs(id)
    }
  }

  /** POL3: 工具栏 ▾ / 文件页菜单里点了工作区行尾的「移除」叉 */
  private onWsRemove(): void {
    const id = this.wsRemoveReq
    if (id !== '') {
      this.doRemoveWs(id)
    }
  }

  private onWsReload(): void {
    this.refreshWs()
  }

  /** v7 O3-3: 侧栏工作区菜单(Windows newSessionIn App.tsx L573-578): 选中工作区 → 切换(非当前时); 添加 → 同 Index.addWorkspaceByPick(LOC-3 D-14) */
  private async addWorkspaceByPick(): Promise<void> {
    if (isLocalKernelUrl(this.store.baseUrl) === '') {
      toast(this.L('tb.wsAddHint'))
      return
    }
    const p = await pickDirectoryPath()
    if (p === '') {
      return
    }
    const r = await addWorkspaceByPath(this.store, p)
    if (!r.ok) {
      this.errMsg = this.L('dock.addWsFailedPrefix') + r.error
      return
    }
    this.refreshWs()
    if (r.id !== '' && r.id !== this.wsData.current) {
      this.doUseWs(r.id)
    }
  }

  /** v7 O3-3: 侧栏工作区菜单(Windows newSessionIn App.tsx L573-578): 选中工作区 → 切换(非当前时) */
  private onWsSide(): void {
    const v = this.wsSideReq
    this.wsMenuOpen = false
    if (v.startsWith(MENU_REMOVE_PREFIX)) {
      // POL3: 行尾「移除」叉(项 id = ws:<id>)
      const rid = v.slice(MENU_REMOVE_PREFIX.length)
      if (rid.startsWith('ws:') && rid.length > 3) {
        this.doRemoveWs(rid.slice(3))
      }
      return
    }
    if (v === 'add') {
      void this.addWorkspaceByPick()
      return
    }
    if (v.startsWith('ws:')) {
      const id = v.slice(3)
      if (id !== '' && id !== this.wsData.current) {
        this.doUseWs(id)
      }
    }
  }

  /** v7 O3-3: 侧栏工作区菜单项(= Windows wsEntries App.tsx L608-619 = Index.wsItemsForMenu): 标题 / 工作区(folder|folder-open, 当前 ✓, meta=path) / sep / 添加工作区… plus */
  private wsSideItems(): MenuItem[] {
    const list: MenuItem[] = []
    const es = wsMenuEntries(this.wsData.items, this.wsData.current, this.L('tb.wsPick'), this.L('tb.wsAdd'),
      this.L('dock.wsRemoveAria'), this.L('dock.wsRemoveOff'))
    for (let i = 0; i < es.length; i++) {
      const e = es[i]
      const m = new MenuItem()
      m.id = e.id; m.label = e.label; m.checked = e.checked; m.icon = e.icon; m.meta = whereOfPath(e.meta)   // POL2/POL3: 所在位置(与文件页 / 工具栏同一规则)
      m.removeAria = e.removeAria; m.removeOff = e.removeOff
      if (e.kind === 'label') { m.disabled = true; m.isLabel = true }   // FIX-4(3): 标题行 = Windows .menu-label
      if (e.kind === 'separator') { m.separatorAbove = true; m.disabled = true }
      list.push(m)
    }
    return list
  }

  /** v7: 菜单选中(过滤 / 右键共用 menuRev, 按「哪个菜单开着」归属分发)。
   *  FIX-8(⑤): 旧实现按 AppStorage 残值分发且从不清 ctxMenuReq → 点过一次右键菜单后 ctxMenuReq 永久非空,
   *  过滤菜单的每次点击都被 ctx 分支吞掉(设备实证: 点「运行中」菜单关闭但 filter 不变)。Windows 基准每个 Menu
   *  有自己的 onSelect 闭包, 信号只归属发出它的菜单 → 这里按开着的菜单分发, 处理后清对应 key。 */
  private onSideMenuPick(): void {
    // v7 O3-3: 侧栏工作区菜单(AppMenu signalKey wsSideReq)——以「菜单开着」为本次点击归属的判据
    if (this.wsMenuOpen) {
      this.onWsSide()
      return
    }
    if (this.filterMenuOpen) {
      this.filterMenuOpen = false
      const side = AppStorage.get<string>('sideMenuReq') ?? ''
      AppStorage.setOrCreate('sideMenuReq', '')
      if (side === 'all' || side === 'running' || side === 'done' || side === 'failed') {
        this.filter = side
      }
      return
    }
    if (this.ctxForId !== '') {
      const id = this.ctxForId
      const ctx = AppStorage.get<string>('ctxMenuReq') ?? ''
      this.ctxForId = ''
      AppStorage.setOrCreate('sideCtxOpen', false)   // FIX-12(①): 菜单由 Index 顶层渲染, 关闭经此键
      AppStorage.setOrCreate('ctxMenuReq', '')
      if (ctx === 'pin') {
        this.doStar(id)
      } else if (ctx === 'rename') {
        this.renameForId = id; this.renameText = this.titleOf(id)
      } else if (ctx === 'export') {
        this.doExport(id)
      } else if (ctx === 'archive') {
        this.doArchive(id)
      } else if (ctx === 'delete') {
        this.doDelete(id)
      }
      return
    }
  }

  /** FIX-12(①): 行菜单改由 Index 顶层渲染(Windows Menu createPortal + placeFloating 钳位): 发布 items + 点击点(窗口坐标),
   *  Index.onSideCtx 用 placeMenuPoint 钳位; 此前在 Sidebar 内 position(点击点) → 行右半边菜单伸出侧栏被中栏盖住。 */
  /** FIX-12(①): 发布工作区菜单 items 给 Index */
  private publishWs(): void {
    AppStorage.setOrCreate('sideWsItems', this.wsSideItems())
    AppStorage.setOrCreate('sideWsRev', (AppStorage.get<number>('sideWsRev') ?? 0) + 1)
  }

  private publishCtx(id: string, x: number, y: number): void {
    if (id === '') {
      this.ctxForId = ''
      AppStorage.setOrCreate('sideCtxOpen', false)
      return
    }
    this.ctxForId = id
    this.ctxX = x
    this.ctxY = y
    AppStorage.setOrCreate('sideCtxItems', this.ctxItems())
    AppStorage.setOrCreate('sideCtxX', x)
    AppStorage.setOrCreate('sideCtxY', y - Metrics.toolbarH)   // 窗口坐标 → Index 根 Stack 坐标(根在工具栏之下)
    AppStorage.setOrCreate('sideCtxOpen', true)
    AppStorage.setOrCreate('sideCtxRev', (AppStorage.get<number>('sideCtxRev') ?? 0) + 1)
  }

  private filterItems(): MenuItem[] {
    const mk = (id: string): MenuItem => {
      const m = new MenuItem()
      m.id = id; m.label = this.filterLabel(id); m.checked = this.filter === id
      return m
    }
    return [mk('all'), mk('running'), mk('done'), mk('failed')]
  }

  /** v7 O3-3 C7: 行菜单与 Windows sessionMenuEntries(Sidebar.tsx L204-215)同序同分隔: 重命名… / 置顶|取消置顶 / 导出 Markdown / ── / 归档(可恢复) / 移到废纸篓(可恢复)(danger) */
  private ctxItems(): MenuItem[] {
    const id = this.ctxForId
    const pinned = this.pinned.has(id)
    const mk = (mi: string, label: string, icon: string, danger: boolean, sep: boolean): MenuItem => {
      const m = new MenuItem()
      m.id = mi; m.label = label; m.icon = icon; m.danger = danger; m.separatorAbove = sep
      return m
    }
    return [
      mk('rename', this.L('side.renameTitle'), 'pencil', false, false),
      mk('pin', (this.pinned.has(id)) ? this.L('side.unpinTitle') : this.L('side.pinTitle'), (this.pinned.has(id)) ? 'star-filled' : 'star', false, false),
      mk('export', this.L('side.exportTitle'), 'download', false, false),
      mk('archive', this.L('side.archiveTitle'), 'archive', false, true),
      mk('delete', this.L('side.trashTitle'), 'trash', true, false)
    ]
  }

  private titleOf(id: string): string {
    for (const r of this.buildRows()) {
      if (r.id === id) {
        return r.title
      }
    }
    return ''
  }

  /** FIX-6: 当前会话 cwd(Windows activeRow?.cwd) */
  private cwdOf(id: string): string {
    if (id === '') { return '' }
    for (const r of this.buildRows()) {
      if (r.id === id) {
        return typeof r.workspace === 'string' ? r.workspace : ''
      }
    }
    return ''
  }

  private doExport(id: string): void {
    // v7 O3-11 导出 Markdown(Windows App.tsx L356-362 + main L1131-1144): GET export.md → picker SAVE → 退路沙箱 exports/
    //   三入口(行 hover 下载钮 / 行右键菜单 / 工具栏文档菜单 doc:export)都汇到这里; 文案「已导出:{path}」/「导出失败:{e}」
    if (id === '') {
      return
    }
    exportSessionMarkdown(this.store, id, this.locale).catch((_e: object) => {
      this.showToast(exportToastText(false, 'error', this.locale), 'error')
    })
  }

  build() {
    Stack({ alignContent: Alignment.TopStart }) {
    Column({ space: 0 }) {
      // ---- v7 头部: macOS 式搜索框 + 紧凑过滤按钮(蓝本 §5.9) ----
      Row({ space: 6 }) {   // O3-17: Windows .sidebar-head gap 6 padding 8(app.css L201)
        // 搜索框: 放大镜 + 输入 + 清除钮; 静息态 fillSecondary 底 + 内描边
        // O3-17: Windows .search-field(app.css L121-129) icon absolute left 8, input 高 26 padding 0 26 0 28 → Stack 叠放, TextInput 外框 = 整个搜索框 [8,60,210,26]
        Stack({ alignContent: Alignment.Start }) {
          // LOC-F3h:Windows .search-field > .hmh-icon 是半透明的 label-tertiary(30% 黑)—— 静息时叠在 fill-secondary 的灰底上比 label3 深, 聚焦白底时才等于 label3
          LucideIcon({ name: 'search', side: 12, color: this.tc(this.searchFocus ? Th.c.label3 : Th.c.label3OnFill) })   // LOC-F3g:Windows app.css L122 12x12(原先是 14)
            .margin({ left: 8 })
          TextInput({ placeholder: this.L('side.search'), text: this.search, controller: this.searchCtl })
            .id('sb-search')
            // LOC-3Tb: 清除钮嵌在本输入框里, 悬停进入事件先子后父 → 指针在清除钮上时这里不排提示, 否则会盖掉清除钮的
            .onHover((h: boolean) => { if (this.clearHeld) { return }; tipHover('sb-search', this.L('side.searchTip'), h) })
            .fontSize(Metrics.fontCallout)
            .fontColor(this.tc(Th.c.label))
            .placeholderColor(this.tc(Th.c.label3))
            .placeholderFont({ size: Metrics.fontCallout })
            .backgroundColor(Color.Transparent)
            .border({ width: 0 })
            .padding({ top: 0, bottom: 0, left: 28, right: 26 })   // LOC-F3p:上下显式写 0(省略时这个平台的默认值很大,高度不足 32 的输入框文字会被上下裁掉)
            .height(26)
            .width('100%')
            .onChange((v: string) => {
              this.search = v
            })
            .onFocus(() => { tipHide(); this.searchFocus = true; AppStorage.setOrCreate('sbSearchFocused', true); this.searchOnFocus() })
            .onBlur(() => { this.searchFocus = false; AppStorage.setOrCreate('sbSearchFocused', false) })
            // LOC-F3w3:落在搜索框里的按下记下坐标(与行内重命名框同一条路, LOC-F3w2)
            .onTouch((e: TouchEvent): void => { this.searchPressTouch(e) })
            .onMouse((e: MouseEvent): void => { this.searchPressMouse(e) })
            // C10(Windows 搜索框 ArrowDown → 聚焦首行; 本平台无行焦点, 等价 = activeId 移动并打开)
            .onKeyEvent((e: KeyEvent): boolean => {
              if (e.type !== KeyType.Down) { return false }
              let mod = false
              try { mod = e.getModifierKeyState !== undefined && (e.getModifierKeyState(['ctrl']) || e.getModifierKeyState(['alt'])) } catch (err) { mod = false }
              if (mod) { return false }   // Ctrl+F 等交给 Index 根容器
              if (e.keyCode === KEY.ESC) {
                // Esc 在 TextInput 获焦时不冒泡(实测根容器收不到) → 本地消费: 非空清空, 已空交还根容器
                if (this.search !== '') { this.search = '' } else { focusControl.requestFocus('root') }
                return true
              }
              if (e.keyCode === KEY.DOWN) { this.listMove(1); return true }
              if (e.keyCode === KEY.UP) { this.listMove(-1); return true }
              if (e.keyCode === KEY.ENTER) { this.listOpen(); return true }
              return false
            })
          if (this.search !== '') {
            // O3-17: Windows .search-clear 18×18 absolute right 4 → 通栏透明 Row 靠右(hitTest Transparent 不挡输入框点击)
            Row() {
              Row() { LucideIcon({ name: 'x', side: 12, color: this.tc(this.clearHeld ? Th.c.label : (this.searchFocus ? Th.c.label3 : Th.c.label3OnFill)) }) }   // LOC-F3h:Windows app.css L131-132
                .width(18)
                .height(18)
                .justifyContent(FlexAlign.Center)
                .id('tip-sb-clear')
                .onHover((h: boolean) => { this.clearHeld = h; tipHover('tip-sb-clear', this.L('side.clearSearch'), h) })
            }
            .width('100%')
            .height('100%')
            .justifyContent(FlexAlign.End)
            .padding({ right: 4 })
            .hitTestBehavior(HitTestMode.Transparent)
            .onClick(() => { tipHide(); this.search = '' })
          }
        }
        .height(26)
        .width('100%')
        // LOC-F3g(Windows app.css L123-130 .search-field input):静息 fill-secondary 底 + border 描边(令牌是 --hmh-border, 对应 Th.c.stroke);
        //   聚焦 bg-elevated + accent 描边 + 外圈 3px accent-fill(外圈画在盒子外面、不占布局位置)
        .backgroundColor(this.tc(this.searchFocus ? Th.c.bgElevated : Th.c.fillSecondary))
        .border({ width: 1, color: this.tc(this.searchFocus ? Th.c.accent : Th.c.stroke) })
        .borderRadius(Metrics.radiusMd)   // O3-17: Windows --hmh-radius-8
        .outline({ width: 3, color: this.searchFocus ? this.tc(Th.c.accentFill) : Color.Transparent })
        .layoutWeight(1)
        // 过滤弹出按钮(图标; 弹 AppMenu)
        Row() {
          // FIX-8(⑤): LucideIcon.color 是普通成员, filter 变后父重渲染不会推新色(设备实证: 选「运行中」后图标仍灰) → 条件渲染重建子组件
          if (this.filter === 'all') {
            LucideIcon({ name: 'list-filter', side: 16, color: this.tc(Th.c.label2) })
          } else {
            LucideIcon({ name: 'list-filter', side: 16, color: this.tc(Th.c.accent) })
          }
        }
          .justifyContent(FlexAlign.Center)
          .width(32)    // O3-17: Windows .pop-up.icon-only width 32, .sidebar-head .pop-up min-height 26(app.css L203)
          .height(26)
          .borderRadius(Metrics.radiusMd)
          .border({ width: 1, color: this.tc(Th.c.separator) })
          .backgroundColor(this.filterMenuOpen ? this.tc(Th.c.fillPrimary) : this.tc(Th.c.bgElevated))
          .shadow({ radius: 2, color: '#0a000000', offsetX: 0, offsetY: 1 })
          .onClick(() => {
            tipHide()
            this.filterMenuOpen = !this.filterMenuOpen
          })
          // O3-6 F2: 过滤钮 tooltip(Windows Sidebar.tsx L148 PopupFilter tip = L.sidebar.filterTip(label))
          .onHover((h: boolean) => {
            if (h) {
              tipScheduleId(this.L('side.filterTip').replace('{l}', this.filterLabel(this.filter)), 'tip-sb-filter')   // FIX-6: 过滤:{label}(Windows Sidebar.tsx L148)
            } else {
              tipHide()
            }
          })
          .id('tip-sb-filter')
          .accessibilityText(this.L('side.filterTip').replace('{l}', this.filterLabel(this.filter)))
      }
      .width('100%')
      .padding({ left: 8, right: 8, top: 8, bottom: 8 })   // O3-17: Windows .sidebar-head padding 8
      .alignItems(VerticalAlign.Center)

      // ---- 工作区行: 文件夹图标 + 名 + ▾(蓝本 §5.9) ----
      Row({ space: 6 }) {
        LucideIcon({ name: 'folder', side: 16, color: this.tc(Th.c.accent) })
        Text(this.currentWsName())
          .fontSize(Metrics.fontBody)   // O3-17: Windows .workspace-bar font body 13 常规(app.css L207-210)
          .fontColor(this.tc(Th.c.label))
          .layoutWeight(1)
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        LucideIcon({ name: 'chevron-down', side: 12, color: this.tc(Th.c.accent) })   // LOC-F3h:Windows app.css L211 .workspace-bar .hmh-icon = accent(实测 rgb(0,122,255); L214 .ws-bar-caret 自己的 label-secondary 被它盖过)
      }
      .height(Metrics.listRowH)   // O3-17: Windows .workspace-bar h 28 padding 0 6 + .ws-anchor margin 0 8 4
      .padding({ left: 6, right: 6 })
      .margin({ left: 8, right: 8, bottom: 4 })
      .width('calc(100% - 16px)')   // O3-17: '100%' 不含 margin(实测行 264 对 Windows 248) → 减去左右 margin 8+8
      .id('tip-sb-ws')
      .onHover((h: boolean) => { tipHover('tip-sb-ws', this.L('side.wsBarAria'), h) })
      .onClick(() => {
        tipHide()
        this.wsMenuOpen = !this.wsMenuOpen
        // POL3: 打开时重拉一次工作区列表(别处刚加的 / 刚移除的不等下一次会话刷新; 与工具栏 ▾ / 文件页同一个做法)
        if (this.wsMenuOpen) { this.publishWs(); this.refreshWs() }
      })

      // ---- v7 O3-3: 工作区菜单 = Windows wsEntries(App.tsx L608-619), 与工具栏 ▾ 同结构(AppMenu):
      //      标题「选择工作区」/ folder-open|folder + 名称 + 当前 ✓ + meta 路径 / sep / 添加工作区… ; 无行间分隔、无右侧 chevron
      // FIX-12(①): 工作区菜单已移至 Index 顶层渲染(sideWs* 信号); 锚点不变 (8, 88)

      // ---- 会话列表(分组) ----
      Scroll(this.scroller) {
        Column({ space: 0 }) {
          if (this.loading) {
            Row({ space: 8 }) {
              MotionSpinner({ side: Metrics.spinnerSize })
              Text(this.L('status.loading')).fontSize(Metrics.fontSubhead).fontColor(this.tc(Th.c.label2))
            }
            .padding(12)
          }
          // v7 O1b-4: 演示模式不是错误 → 次要色提示(不红)。FIX-14: 演示模式有示例会话, 列表为空才提示
          if (this.sessions.length === 0 && this.store.isDemo()) {
            Text(this.locale === 'en' ? 'Demo mode' : '演示模式')
              .fontSize(Metrics.fontSubhead)
              .fontColor(this.tc(Th.c.label2))
              .padding({ left: 12, right: 12, top: 8, bottom: 4 })
              .width('100%')
          } else if (this.errMsg !== '') {
            Text(this.errMsg).fontSize(Metrics.fontSubhead).fontColor(this.tc(Th.c.redText)).padding({ left: 12, right: 12, top: 8, bottom: 4 }).width('100%')
          }
          ForEach(this.groups(), (g: SessionGroup) => {
            Column({ space: 0 }) {
              // v7 O3-3 C4 分组头(Windows app.css L218-227): 高 24 · gap 4 · padding 0 6 · 圆角 6 · 次要色 subheadline semibold
              //   chevron-right 12(展开旋转 90°, dur-base 200ms ease-out) + folder 12 + 组名 + **右侧独立**「N 个会话」(callout 次要色)
              Row({ space: 4 }) {
                Row() {
                  LucideIcon({ name: 'chevron-right', side: 12, color: this.groupHeld === g.workspace ? this.tc(Th.c.label) : this.tc(Th.c.label2) })
                }
                  .width(12)
                  .height(12)
                  .flexShrink(0)
                  .justifyContent(FlexAlign.Center)
                  .rotate({ angle: g.collapsed ? 0 : 90 })
                  .animation({ duration: Th.dur(Motion.base), curve: Motion.easeOut })
                LucideIcon({ name: 'folder', side: 12, color: this.groupHeld === g.workspace ? this.tc(Th.c.label) : this.tc(Th.c.label2) })
                  .flexShrink(0)
                Text(wsGroupName(g.workspace) === '' ? this.L('side.noWs') : wsGroupName(g.workspace))
                  .fontSize(Metrics.fontSubhead)
                  .fontWeight(600)   // Windows --hmh-weight-semibold 600; ArkTS FontWeight 无 SemiBold(本平台枚举仅 Lighter/Normal/Regular/Medium/Bold/Bolder)
                  .fontColor(this.groupHeld === g.workspace ? this.tc(Th.c.label) : this.tc(Th.c.label2))
                  .layoutWeight(1)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                  .margin({ left: 2 })
                Text(this.L('side.sessionCount').replace('{n}', String(g.rows.length)))
                  .fontSize(Metrics.fontCallout)
                  .fontWeight(FontWeight.Regular)
                  .fontColor(this.tc(Th.c.label2))
                  .flexShrink(0)
              }
              .width('100%')
              .height(24)
              .padding({ left: 6, right: 6 })
              .borderRadius(Metrics.radiusSm)
              .backgroundColor(this.groupHeld === g.workspace ? this.tc(Th.c.fillTertiary) : Color.Transparent)
              .accessibilityText(this.L('side.groupAria').replace('{n}', wsGroupName(g.workspace) === '' ? this.L('side.noWs') : wsGroupName(g.workspace)).replace('{c}', String(g.rows.length)))
              .onHover((h: boolean) => { this.groupHeld = h ? g.workspace : '' })
              .onClick(() => {
                this.collapsed = toggleGroup(this.collapsed, g.workspace)
                this.store.collapsedGroups = this.collapsed
              })
              if (!g.collapsed || this.search.trim() !== '') {
                ForEach(g.rows, (s: SessionRow) => {
                  // v7 O3-3 C5/C6: 独立组件(响应 hover / 选中 / 置顶状态变化)
                  SessionRowItem({
                    row: s, active: s.id === this.activeId, pinned: this.pinned.has(s.id), running: s.running,
                    renaming: this.renameForId === s.id, winActive: this.winActive, locale: this.locale,
                    renameInitial: this.renameForId === s.id ? this.renameText : s.title,
      titleText: s.title, timeLabel: rowTime(s.updatedAt),   // LOC-3 缺陷 3: 原始类型 @Prop 才随重命名回灌
                    onOpen: (id: string): void => { this.openSession(id) },
                    onPin: (id: string): void => { this.doStar(id) },
                    onExport: (id: string): void => { this.doExport(id) },
                    onArchive: (id: string): void => { this.doArchive(id) },
                    onTrash: (id: string): void => { this.doDelete(id) },
                    onRename: (id: string, title: string): void => { this.renameText = title; this.doRename(id) },
                    onCancelRename: (): void => { this.renameForId = '' },
                    onContext: (id: string, x: number, y: number): void => { this.publishCtx(id, x, y) }
                  })
                }, (s: SessionRow) => s.id + '|' + s.title + '|' + rowTime(s.updatedAt))   // LOC-3 缺陷 3: ForEach 同键不重跑 itemGen(闭包里是旧 s), 重命名/时间变化须经键变更重建行(Windows React 每次都重渲)
              }
            }
            .width('100%')
            .margin({ top: 4 })
          }, (g: SessionGroup) => groupKey(g))
          if (this.nextCursor !== '') {
            Text(this.L('side.loadMore'))
              .fontSize(Metrics.fontSubhead)
              .fontColor(this.tc(Th.c.accent))
              .margin({ top: 8, bottom: 8 })
              .onClick(() => this.loadMore())
          }
          // 底部留白(Toast/浮层不遮挡)
          Blank().height(16)
        }
        .width('100%')
        // FIX-33: Column 默认 alignItems Center → 统一左起排布(= Windows 列表容器; 行 margin-left 10 从列左缘起算)
        .alignItems(HorizontalAlign.Start)
      }
      .layoutWeight(1)
      .width('100%')
      // FIX-33(Windows app.css L238 .session-list: 普通滚动容器 padding 4px 6px, 内容从顶部开始, 会话再少也不居中):
      //   本平台 Scroll 内容比可用空间矮时默认居中排布(演示态 3 行: 内层 Column 比 Scroll 顶低 221px) → align(Top) 顶对齐;
      //   左右内边距 8 → 6(= Windows), 组标题宽 248 → 252
      .padding({ left: 6, right: 6 })
      .align(Alignment.Top)
      .scrollBar(BarState.Off)

      // v7 O3-2 B5: 侧栏底部「演示模式 · 未连接服务」已删 → 工具栏「演示模式」胶囊(点开连接引导)
    }
    .width(this.drawerW > 0 ? this.drawerW : Metrics.sidebarW)   // A9: 抽屉 280 / 三栏 264(实例上设 width 对父测量不可靠, 由组件根自定)
    .flexShrink(0)
    .height('100%')
    // FIX-2(3) 玻璃底色 — 实测结论(2026-12-04, KaihongOS 6.1.1.17 / API20 SDK, w780 抽屉 + w1160 常驻, light, 像素脚本 .hm-tmp/fix1-reg.cjs):
    //   · backdropBlur(24) 在本平台可编译且真实生效: 抽屉 72% 半透明空白区 [100,300][250,600] 起伏 min→max 从 53 色阶(无 blur)压到 6 色阶(blur)。
    //   · 文字笔画「未记录工作区」区 min: 常驻侧栏 1.33 / 抽屉 solid 1.33 / 抽屉 72% 无 blur 0.67 / 抽屉 72% + blur 0.67 → 均为清晰黑字, 不发灰。
    //   · 底色四点 (20,140)/(200,140)/(100,300)/(250,600): 抽屉 solid 237/238/236/236; 72% + blur 232/233/231/231(混入 scrim 18%, 均匀)。
    //   · FIX-1 当时的"72% 必发灰"是 bgGlass(62%)叠 scrim 的结果(min 122), 与 bgGlassSidebar(72%)无关; 本版抽屉与常驻侧栏同一 token + 同一 blur。
    //   Windows 基准: tokens.css L74 --hmh-bg-glass-sidebar rgb(240 240 243 / 80%), L77 --hmh-glass-blur blur(24px) saturate(180%);
    //   app.css L309 .sidebar{backdrop-filter:var(--hmh-glass-blur)}, L311 非 acrylic 材质降级为 none。
    //   注意: ArkUI 同一属性链上两个 .backdropBlur() 后者覆盖前者, 所以抽屉与常驻共用下面这一条, 不按 drawerW 分叉。
    .backgroundColor(this.drawerW > 0 ? this.tc(Th.c.bgGlassSidebar) : this.tc(Th.glass(true)))   // 抽屉/常驻同一玻璃 token(蓝本 §5.9 / 令牌 2.2 bg-glass-sidebar 72%)
    .backdropBlur(24)   // 对照 Windows app.css:309 backdrop-filter var(--hmh-glass-blur) blur(24px); 实机像素验证有效(见上注释)
    .opacity(this.themeRev >= 0 ? 1 : 1)   // 建立主题依赖: themeRev 变 → 重渲染
    .opacity(this.transRev >= 0 ? 1 : 1)   // O2-e: 透明度依赖(Th.glass)
    .id('p-sidebar')   // O3-13 parity: 侧栏区域根
    .alignItems(HorizontalAlign.Start)

    // ---- 过滤菜单(Stack 条件子节点; 蓝本 §5.6) ----
    if (this.filterMenuOpen) {
      AppMenu({ items: this.filterItems(), signalKey: 'sideMenuReq', menuW: 160, focusId: 'mk-side-filter', returnFocusId: 'tip-sb-filter', escCloses: true, onClose: () => { this.filterMenuOpen = false } })   // LOC-F3l:键盘导航;关掉后焦点回到过滤钮;这个菜单不在根容器的层栈里 → Esc 自己关
        .position({ x: Metrics.sidebarW - 172, y: 44 })
        .zIndex(200)
    }
    // ---- 会话行右键/长按菜单: FIX-12(①) 已移至 Index 顶层渲染(sideCtx* 信号), 不再在此 Stack 内(会伸出侧栏被中栏盖住) ----
    }
  }

  /** 句首大写, 不全大写(蓝本 §5.9 分组标题) */
  private titleCase(zh: string): string {
    if (zh.length === 0) {
      return zh
    }
    const c = zh.charAt(0)
    if (c >= 'a' && c <= 'z') {
      return c.toUpperCase() + zh.slice(1)
    }
    return zh
  }


  // ---------- 动作 ----------
  /** 发 Toast:v7 O3-3 走的是旧信号(一律按 info 渲染);LOC-F3r 起走 components/Toast 的 toast(),种类与 Windows toast({ text, kind }) 相同 */
  private showToast(text: string, kind: string = 'info', durationMs: number = 4000): void {
    toast(text, kind, durationMs)
  }

  private doStar(id: string): void {
    if (this.pinned.has(id)) { this.pinned.delete(id) } else { this.pinned.add(id) }
    this.store.savePinned(this.pinned)
  }

  /** 归档(可恢复):行内按钮 / 长按菜单 / 工具栏文档菜单(doc:archive, 动的是当前会话)三个入口都到这里 */
  private doArchive(id: string): void {
    this.store.api().postJson<Object>('/api/sessions/' + encodeURIComponent(id) + '/archive', null)
      .then((_r: Object) => {
        this.afterSessionOp('archive', id)
        this.refresh()
      })
      .catch((e: object) => { this.showToast(this.errText(e), 'error') })
  }

  /** v7 O3-3 C8: 移到废纸篓 = 无行内确认, 直接执行 + Toast(Windows p.sessionOp(id,'delete') + L.sidebar.deleted 可恢复文案) */
  private doDelete(id: string): void {
    this.store.api().postJson<Object>('/api/sessions/' + encodeURIComponent(id) + '/delete', null)
      .then((_r: Object) => {
        this.afterSessionOp('delete', id)
        this.refresh()
      })
      .catch((e: object) => { this.showToast(this.errText(e), 'error') })
  }

  /** LOC-F3r(Windows App.tsx sessionOp 的成功分支): 提示带会话 id、种类 success;动的是当前打开的会话 → 离开它:
   *  当前会话置空 + 换成空流(startSse(''): 停掉它的实时流、清消息与等待 / 排队标记, 主区回到空态)——
   *  Windows = setActiveSession('') + setItems([]) + leaveSession()。此前归档不处理当前会话、移到废纸篓只把当前会话置空,
   *  主区都还停在已被移走的会话上。 */
  private afterSessionOp(op: string, id: string): void {
    const key = op === 'archive' ? 'side.archived' : 'side.trashDone'
    this.showToast(this.L(key).replace('{id}', id), 'success')
    if (this.activeId === id) {
      this.activeId = ''
      this.store.startSse('')
    }
  }

  /** Windows App.tsx commitRename: 名字 = 两头去空白后的前 120 个字符; 空名 / 与现名相同 → 不发请求也不提示;
   *  先上屏, 内核拒绝时回滚;成功与失败都提示 2.5s(LOC-F3s 前: 成功没提示、失败静默)。
   *  LOC-F3v / LOC-F3v2: runtime 里还没有的会话(本地新建、没发过消息)改名会 404 —— 算存下、提示成功, 新名字留在界面上,
   *  由 AppStore 的改名账本对上内核的记录后按记录号补存 */
  private doRename(id: string): void {
    const title = this.renameText.trim().slice(0, 120)
    this.renameForId = ''
    if (title === '' || title === this.titleOf(id)) { return }
    // Windows L543-546: 先上屏(optimistic), runtime 拒绝时回滚
    const cur = this.titleOf(id)
    this.sessions = withSessionTitle(this.sessions, id, title)
    this.publishTitle()
    this.store.renameSession(id, title, this.cwdOf(id)).then((r: RenameOutcome): void => {   // LOC-F3v2: cwd 是本地那一行的, 对账要用
      if (r.kind === 'failed') {
        this.sessions = withSessionTitle(this.sessions, id, cur)
        this.publishTitle()
        this.showToast(this.L('side.renameFailed').replace('{e}', r.error !== null ? this.errText(r.error) : ''), 'error', 2500)
        return
      }
      // saved = 存进去了;notFound(LOC-F3v) = runtime 里还没有这个会话, 名字先留在界面上 —— 都算存下
      this.showToast(this.L('side.renamed').replace('{t}', title), 'success', 2500)
      this.refresh()
    })
  }

  private filterLabel(f: string): string {
    if (f === 'running') {
      return this.L('side.filterRunning')
    }
    if (f === 'done') {
      return this.L('side.filterDone')
    }
    if (f === 'failed') {
      return this.L('side.filterFailed')
    }
    return this.L('side.filterAll')
  }

  private currentWsName(): string {
    for (let i = 0; i < this.wsData.items.length; i++) {
      if (this.wsData.items[i].id === this.wsData.current) {
        return this.wsData.items[i].name
      }
    }
    return this.L('side.noWs')
  }

  private groups(): SessionGroup[] {
    let rows = this.buildRows()
    const q = this.search.trim().toLowerCase()
    if (q !== '') {
      // Windows App.tsx L944: 过滤 id / 标题 / task 三字段
      const kept: SessionRow[] = []
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i]
        if (r.id.toLowerCase().indexOf(q) >= 0 || r.title.toLowerCase().indexOf(q) >= 0 || r.task.toLowerCase().indexOf(q) >= 0) {
          kept.push(r)
        }
      }
      rows = kept
    }
    // v7 O3-3 C4: 当前工作区组置顶(Windows curWsPath)
    let curPath = ''
    for (let i = 0; i < this.wsData.items.length; i++) {
      if (this.wsData.items[i].id === this.wsData.current) {
        curPath = this.wsData.items[i].path
        break
      }
    }
    return groupByWorkspace(applyFilter(rows, this.filter === 'running' ? 'running' : (this.filter === 'done' ? 'done' : (this.filter === 'failed' ? 'failed' : 'all'))), this.collapsed, curPath)
  }

  /** 当前工作区路径(Windows newSession L549: ws.items.find(w => w.id === ws.current)?.path ?? '') */
  private currentWsPath(): string {
    const items = this.wsData?.items
    if (!Array.isArray(items)) { return '' }
    for (let i = 0; i < items.length; i++) {
      if (items[i].id === this.wsData.current) {
        return items[i].path ?? ''
      }
    }
    return ''
  }

  private buildRows(): SessionRow[] {
    let rows: SessionRow[] = []
    const busy = this.store.serverState?.busySessions ?? []
    for (let i = 0; i < this.sessions.length; i++) {
      const s = this.sessions[i]
      const r = new SessionRow()
      r.id = s.id
      r.title = s.title !== '' ? s.title : (s.task !== '' ? s.task.slice(0, 40) : s.id.slice(0, 12))
      r.title = this.store.renameTitle(s.id, r.title)   // LOC-F3v(Windows refreshSessions: overlay[s.id] ?? s.title): 改了名还没存进去的, 用覆盖表里的
      r.task = s.task
      r.outcome = s.outcome
      r.workspace = s.cwd
      r.running = busy.indexOf(s.id) >= 0
      r.turns = s.turns
      r.toolUses = s.toolUses
      r.pinned = this.pinned.has(s.id)
      r.updatedAt = s.updatedAt
      rows.push(r)
    }
    // FIX-7(Windows newSession L550): 新建会话的本地占位行「新会话」插到列表最前(cwd = 当前工作区), 选中态随 activeId
    rows = withLocalPlaceholder(rows, this.activeId ?? '', this.store.renameTitle(this.activeId ?? '', this.L('side.newTitle')), this.currentWsPath(), new Date().toISOString())
    return rows
  }

  /** LOC-F3w3:落在搜索框里的那一次按下(触摸)—— 只记 Down */
  private searchPressTouch(e: TouchEvent): void {
    if (e.type !== TouchType.Down || e.touches.length === 0) { return }
    this.searchPressX = e.touches[0].windowX
    this.searchPressY = e.touches[0].windowY
  }

  /** LOC-F3w3:同上, 鼠标左键按下 */
  private searchPressMouse(e: MouseEvent): void {
    if (e.button !== MouseButton.Left || e.action !== MouseAction.Press) { return }
    this.searchPressX = e.windowX
    this.searchPressY = e.windowY
  }

  /** LOC-F3w3(Windows: 点到搜索框外面 —— 空白处、会话行、清除钮 —— 输入框就失焦):这个平台上触摸别处 TextInput 不失焦
   *  (2026-12-19 取证机实测, 包 40560378…)。与行内重命名框同一条路(LOC-F3w2):根每报一次按下(model/RootDown.ets;
   *  工具栏的按钮区由 components/Toolbar.ets 的 btnTouch 报), 搜索框拿着焦点时推迟到这一轮事件之后对坐标:
   *  按下不是落在搜索框里的那一次 → 让输入框退出编辑态(控制器自己的 stopEditing:失焦, 之后的按键归根容器);是 → 不动。
   *  不用 focusControl.requestFocus('root') 交还焦点:在这台系统上它只返回 true、输入框不会失焦(2026-12-19 三个探针包,
   *  按下之后 0 / 60 / 400 毫秒三个时刻都量过);按 Esc 会让输入框失焦是系统自己的行为, 与那两处 requestFocus 无关。
   *  推迟是为了让搜索框自己的记按下先到。鼠标:重命名框上量到点别处会自己失焦、发生在松开之后(LOC-F3w2), 搜索框上没量
   *  (取证机上打不出真的鼠标按下)—— 所以推迟之后再看一次 searchFocus, 已经失焦的就不再动。 */
  private onSearchRootDown(): void {
    if (!this.searchFocus) { return }
    setTimeout((): void => {
      if (!this.searchFocus) { return }
      const x = AppStorage.get<number>(ROOT_DOWN_X) ?? -1
      const y = AppStorage.get<number>(ROOT_DOWN_Y) ?? -1
      if (!pressInside(this.searchPressX, this.searchPressY, x, y)) {
        this.searchCtl.stopEditing()
      }
    }, 0)
  }

  /** POL5:Index 打开了对话框 → 搜索框退出编辑态(没拿着焦点时这一下什么都不发生) */
  private onInputHandoff(): void {
    try { this.searchCtl.stopEditing() } catch (e) { /* 忽略 */ }
  }

  /** LOC-F3w3:Ctrl+F 聚焦搜索框并全选(Windows: focus + select())。已经拿着焦点 → 立刻全选(再 requestFocus 不会触发 onFocus);
   *  没拿着 → 记下, 等拿到焦点那一刻再全选(searchOnFocus):焦点要下一帧才到, 紧跟着的全选不生效、光标停在末尾
   *  (LOC-F3w2 量到的; 2026-12-19 取证机上点别处失焦之后又量到一次:Ctrl+F 再打字, 字接在了后面)。
   *  节点没挂上(窄窗口里侧栏是收起的抽屉)时 requestFocus 回 false:不会有焦点来, 记下的那笔撤掉。 */
  private searchFocusAndSelect(): void {
    if (this.searchFocus) {
      this.searchSelectAll()
      return
    }
    this.searchSelectOnFocus = true
    if (!focusControl.requestFocus('sb-search')) { this.searchSelectOnFocus = false }
  }

  /** LOC-F3w3:拿到焦点那一刻, 之前记下的全选现在做(只做一次;点进搜索框拿到的焦点没有记账, 不全选) */
  private searchOnFocus(): void {
    if (!this.searchSelectOnFocus) { return }
    this.searchSelectOnFocus = false
    this.searchSelectAll()
  }

  /** LOC-F3w3:有字才全选 */
  private searchSelectAll(): void {
    const n = this.search.length
    if (n > 0) { try { this.searchCtl.setTextSelection(0, n) } catch (e) { /* 忽略 */ } }
  }

  /** O3-7: Index 根容器快捷键信号(Ctrl+F 聚焦全选 / Esc 清空或失焦 / ↑↓ 移动 / Enter 打开) */
  private onKeyReq(): void {
    const req = this.keyReq
    if (req === 'focus') {
      // Windows L731-736: 侧栏可见后 focus + select()
      setTimeout(() => { this.searchFocusAndSelect() }, 0)
    } else if (req === 'esc') {
      // 已空 → 失焦(本平台无 focusControl.clearFocus: 把焦点交还根容器, 同时保证全局快捷键可达)
      if (this.search !== '') { this.search = '' } else { focusControl.requestFocus('root') }
    } else if (req === 'up') {
      this.listMove(-1)
    } else if (req === 'down') {
      this.listMove(1)
    } else if (req === 'open') {
      this.listOpen()
    }
  }

  /** 可见行 id 序(Windows Sidebar.tsx L103-123: 跳过收起组; 搜索时全部展开) */
  private visibleIds(): string[] {
    const g = this.groups()
    const out: string[] = []
    if (!Array.isArray(g)) { return out }
    for (let i = 0; i < g.length; i++) {
      if (g[i].collapsed && this.search.trim() === '') { continue }
      const rows = g[i].rows
      if (!Array.isArray(rows)) { continue }
      for (let j = 0; j < rows.length; j++) { out.push(rows[j].id) }
    }
    return out
  }

  /** C10: ↑↓ 在可见行间环绕移动并打开(Windows L103-123 move → open) */
  private listMove(dir: number): void {
    const ids = this.visibleIds()
    if (ids.length === 0) { return }
    const next = moveListCursor(this.activeId, ids, dir)
    if (next === this.activeId) { return }
    this.openSession(next)
  }

  /** C10: Enter / 空格 打开当前行 */
  private listOpen(): void {
    if (this.activeId !== '') { this.openSession(this.activeId) }
  }

  private openSession(id: string, fresh: boolean = false): void {
    this.activeId = id
    // FIX-17 ② 回归修复: Windows openSession(App.tsx L516-524) = setActiveSession + 清 items + 加载预览; 此前只改 activeId 发信号,
    //   startSse(id) 无人调用 → chat.sessionId 停在 ''(Bootstrap startSse(''))→ reducer inView 门控把该会话全部事件挡掉, 流区恒空态
    //   (旧 reducer「当前会话为空时全部放行」曾掩盖此缺口; 与 Index.newSessionLayer / SessionsPage.openSession 同路径)
    if (id !== '') {
      this.store.startSse(id)
    }
    AppStorage.setOrCreate('openSessionReq', id)
    AppStorage.setOrCreate('openSessionRev', (AppStorage.get<number>('openSessionRev') ?? 0) + 1)
  }

  private async refresh(): Promise<void> {
    // FIX-14: 演示模式不再早退 —— 照常走 store.api()(演示时由假运行时应答, 侧栏拿到与 Windows 同形的示例会话)
    // FIX-35: 领序号; await 期间若有新刷新(6 个触发源之一)或进出演示模式 → 这份结果作废, 成功 / 失败都不写
    const my = ++this.refreshSeq
    const demoAtStart = this.store.isDemo()
    this.loading = true
    this.errMsg = ''
    try {
      const resp = await this.store.api().getJson<Object>('/api/sessions?limit=50')
      const g = guardSessionsResp(resp)
      if (!adoptRefresh(my, this.refreshSeq, demoAtStart, this.store.isDemo())) {
        // FIX-14: await 期间进出演示模式 → 这份结果已过期(真实 / 假宿主二选一已变); 模式变化本身经 demoRev @Watch 已触发新刷新, 这里只丢弃
        return
      }
      this.sessions = withRenameTitles(g.sessions, this.store.renameTitlesFor(g.sessions))   // LOC-F3v2(Windows refreshSessions: 列表到了先对账, 对上的那一行标题 = 待补存的名字)
      this.nextCursor = g.nextCursor
      if (g.sessions.length === 0) {
        this.errMsg = this.L('side.empty')
      }
    } catch (e) {
      // FIX-35: 旧请求晚到的失败不写回(否则列表已到位却常驻「网络不可达」); 最新一次失败照常提示
      if (adoptRefresh(my, this.refreshSeq, demoAtStart, this.store.isDemo())) {
        this.errMsg = this.errText(e)
      }
    }
    if (adoptRefresh(my, this.refreshSeq, demoAtStart, this.store.isDemo())) {
      this.loading = false
      this.publishTitle()   // v7 O3-2: 列表到位后刷新工具栏标题
    }
  }

  private async refreshWs(): Promise<void> {
    try {
      const demoAtStart = this.store.isDemo()
      const resp = await this.store.api().getJson<Object>('/api/workspaces')
      if (this.store.isDemo() !== demoAtStart) {
        await this.refreshWs()
        return
      }
      const o = resp as Record<string, Object>
      const cur = typeof o['current'] === 'string' ? o['current'] as string : ''
      const rawItems = o['items'] as Object[]
      const items: WorkspaceInfo[] = []
      if (rawItems instanceof Array) {
        for (let i = 0; i < rawItems.length; i++) {
          const w = rawItems[i] as Record<string, Object>
          items.push({ id: w['id'] as string, name: w['name'] as string, path: w['path'] as string } as WorkspaceInfo)
        }
      }
      this.wsData = { current: cur, items: items } as WorkspacesResp
      // v7 O3-2: 发布给工具栏(▾ 启用态 / 无会话时标题 = 工作区名)与 Index(工作区菜单数据)
      let nm = ''
      for (let i = 0; i < items.length; i++) {
        if (items[i].id === cur) {
          nm = items[i].name
          break
        }
      }
      AppStorage.setOrCreate('wsLoaded', true)
      AppStorage.setOrCreate('wsCurrent', cur)
      AppStorage.setOrCreate('wsItems', items)
      AppStorage.setOrCreate('wsName', nm)
      AppStorage.setOrCreate('wsRev', (AppStorage.get<number>('wsRev') ?? 0) + 1)
      this.publishTitle()
      // POL3: 菜单开着的时候列表重拉过(打开时就重拉一次)→ 新列表再发一遍给根层渲染的菜单, 它的行数与定位跟着新
      if (this.wsMenuOpen) { this.publishWs() }
    } catch (e) {
      // 真实内核不可达: ▾ 仍可用(空表), 不报错
      AppStorage.setOrCreate('wsLoaded', true)
      AppStorage.setOrCreate('wsItems', [])
      AppStorage.setOrCreate('wsName', '')
      AppStorage.setOrCreate('wsRev', (AppStorage.get<number>('wsRev') ?? 0) + 1)
    }
  }

  private async doUseWs(id: string): Promise<void> {
    const my = this.refreshSeq   // FIX-35: 失败提示按号守卫
    try {
      const req: WsUseReq = { id: id }
      await this.store.api().postJson<Object>('/api/workspaces/use', req)
      this.wsMenuOpen = false
      this.refreshWs()
      this.refresh()
    } catch (e) {
      // FIX-35: 失败提示只在期间没有新刷新时写(新刷新自己负责列表与提示)
      if (adoptStaleError(my, this.refreshSeq)) {
        this.errMsg = this.errText(e)
      }
    }
  }

  /** POL3: 从列表移除工作区(网页版 .wsx 同款): POST /api/workspaces/delete → 用回执里的新列表发布(三个菜单 / 文件页 / 标题都读它)。
   *  只动列表: 磁盘上的文件与归在这个工作区下的会话都不删(想再用, 再添加一次就行)。当前工作区与最后一个工作区内核拒删 → 中文说明。 */
  private async doRemoveWs(id: string): Promise<void> {
    let name = id
    for (let i = 0; i < this.wsData.items.length; i++) {
      if (this.wsData.items[i].id === id) {
        name = this.wsData.items[i].name
      }
    }
    try {
      const resp = await this.store.api().postJson<Object>('/api/workspaces/delete', { id: id } as WsUseReq)
      const d = resp as Record<string, Object>
      const rawItems = d['items']
      const items: WorkspaceInfo[] = []
      if (rawItems instanceof Array) {
        for (let i = 0; i < rawItems.length; i++) {
          const w = rawItems[i] as Record<string, Object>
          items.push({ id: w['id'] as string, name: w['name'] as string, path: w['path'] as string } as WorkspaceInfo)
        }
      }
      this.wsData = { current: this.wsData.current, items: items } as WorkspacesResp
      AppStorage.setOrCreate('wsItems', items)
      AppStorage.setOrCreate('wsRev', (AppStorage.get<number>('wsRev') ?? 0) + 1)
      toast(this.L('dock.wsRemoved').replace('{n}', name), 'success')
    } catch (e) {
      const key = wsRemoveErrorKey(this.errText(e))
      this.errMsg = key === '' ? this.errText(e) : this.L(key)
    }
  }

  private async loadMore(): Promise<void> {
    if (this.nextCursor === '') {
      return
    }
    // FIX-35: 追加不领新号 —— 期间有新刷新或模式变了就丢弃(不把旧 cursor 的数据接到新列表上)
    const my = this.refreshSeq
    const demoAtStart = this.store.isDemo()
    try {
      const resp = await this.store.api().getJson<Object>(`/api/sessions?limit=50&cursor=${encodeURIComponent(this.nextCursor)}`)
      const g = guardSessionsResp(resp)
      if (!adoptAppend(my, this.refreshSeq, demoAtStart, this.store.isDemo())) {
        return
      }
      const page = withRenameTitles(g.sessions, this.store.renameTitlesFor(g.sessions))   // LOC-F3v2: 翻页那一页也照样对
      const merged = this.sessions.slice()
      for (let i = 0; i < page.length; i++) {
        merged.push(page[i])
      }
      this.sessions = merged
      this.nextCursor = g.nextCursor
    } catch (e) {
      if (adoptStaleError(my, this.refreshSeq)) {
        this.errMsg = this.errText(e)
      }
    }
  }

  private errText(e: object): string {
    const err = e instanceof ApiError ? e as ApiError : toApiError(e)
    if (err.code === 'auth-required') {
      return this.L('err.auth403')
    }
    if (err.status === 0) {
      return this.L('err.unreachable')
    }
    return `HTTP ${err.status}: ${err.message}`
  }
}
