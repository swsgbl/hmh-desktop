/**
 * v7 O3-4 · D3 文件页签(Windows Inspector.tsx FilesPane L150-196 + panels.css L35-47 1:1)
 *   组「工作区」(仅 wsLoaded 时): 工作区弹出钮(AppMenu 复用, value = 当前工作区名) + 添加行(输入框「添加工作区(绝对路径)…」+「浏览…」钮)
 *   组「文件」: 面包屑(路径在左, '' →「(选择工作区根)」;「上级」钮在右端)+ 列表(行高 26, 目录在前, accent 图标)
 *             空态: (空目录) / 加载中… / host 未连接
 *   预览组(点文件后): 「名(预览,64KB 上限)」+ 等宽 pre(max 320)
 *   数据源(运行时 HTTP): GET /api/workspaces · POST /api/workspaces {name,path} · POST /api/workspaces/use(经 AppStorage wsUseReq 由 Sidebar 执行)
 *             GET /api/fs?path=… · GET /api/fs/read?path=…
 *   加载时机 = Windows App.tsx L914-915: 切到文件页签 且 data===null 且 host ready → 从当前工作区的根目录开始(POL2, 2027-01-01; 此前空路径列的是文件系统根, 用户得自己一层层点进工作区) / refreshWorkspaces
 */
import { hilog } from '@kit.PerformanceAnalysisKit'
import { AppStore } from '../model/AppStore'
import { t } from '../model/I18n'
import { FontStack, Th, Metrics } from '../theme/Theme'
import { FsDirResp, FsEntry, FsReadResp, WorkspaceInfo, WorkspacesResp } from '../model/Types'
import { guardFsDir, guardFsRead, guardWorkspacesResp } from '../model/Guards'
import { wsNameOf, isAbsPath, parentOf, fsQuery, fsReadQuery, fsRows, fsEmptyKey, previewHead, wsCurrentName, wsSwitched, whereOfPath } from '../model/DockFiles'
import { isLocalKernelUrl, pickDirectoryPath } from '../model/PickDir'
import { MenuItem, AppMenu, menuHeight, placeMenuBelow, MENU_REMOVE_PREFIX, menuWidthFor } from '../components/Menu'
import { LucideIcon } from '../components/LucideIcon'
import { GroupCell, GroupHeading, GroupHairline } from '../components/GroupCell'
import { tipHover, tipHide } from './Tooltip'
import { toast } from './Toast'

/** 独立请求体 class(@Component 外部定义, 严格模式禁字面量 as any) */
class WsAddReq {
  name: string = ''
  path: string = ''
}

@Component
export struct FilesPane {
  /** FIX-15: host 就绪(重连成功)→ 若停在文件页签则立即拉工作区 + 根列表(Windows App.tsx L931-937 deps 含 hostState; 原只在 aboutToAppear / 切页签时拉) */
  @Prop @Watch('onHostReady') hostReady: boolean = false
  @Prop wsLoaded: boolean = false
  @StorageProp('themeRev') themeRev: number = 0
  /** FIX-4: 主题取值出口(方法体内读 this.themeRev → ArkUI 运行时把该属性登记为依赖; themeRev 变 → 此处重算)。
   *  根节点的 .opacity(themeRev) 挂钩不会传给子节点; getter 出口在本平台冷启动即崩(TypeError)——一律方法出口。 */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }
  @StorageProp('localeRev') localeRev: number = 0
  @StorageProp('wsRev') wsRev: number = 0
  @StorageProp('wsItems') wsItems: WorkspaceInfo[] = []
  /** LOC-3F: 当前工作区变化 → 文件页回到新工作区根(Windows App.tsx useWorkspace / switchWorkspace 成功后 setFsData(null))。
   *  632f2dc 的说明写了「reload on wsCurrent change」, 但这里一直没挂 @Watch —— 菜单钮 / 内核 current 变了,
   *  文件列表却停在旧工作区目录。现在挂上; 同值重写(Sidebar / 本页 refreshWs 都会写 wsCurrent)由 onWsCurrent
   *  比上一次 id 后忽略, 不冲掉用户正在浏览的子目录。 */
  @StorageProp('wsCurrent') @Watch('onWsCurrent') wsCurrent: string = ''
  @StorageProp('menuRev') @Watch('onMenuPick') menuRev: number = 0
  private store: AppStore = AppStore.get()
  @State wsMenuOpen: boolean = false
  /** LOC-F3l:根容器「全局快捷键一并关掉全部浮层」的计数;变了 = 这个菜单也该收起(与侧栏过滤菜单同理, 不在根容器的层栈里) */
  @StorageProp('menuKbCloseAll') @Watch('onCloseAllReq') closeAllRev: number = 0
  /** LOC-3F: 上一次的工作区 id(aboutToAppear 初始化; @StorageProp 的 @Watch 不带旧值, 自己记) */
  private lastWsId: string = ''
  /** FIX-38: 视口 = 窗口内容区 + 工具栏(DockPane 传入 Index 的 winW / winH+toolbarH), 钳位用窗口坐标 */
  @Prop winW: number = 1160
  @Prop winH: number = 748
  /** FIX-38: 弹出钮与面板根在窗口里的位置(onAreaChange 的 globalPosition 即窗口坐标; update 周期可能读到非法值 → 守卫) */
  @State wsBtnL: number = 0
  @State wsBtnT: number = 0
  @State wsBtnB: number = 0
  @State rootL: number = 0
  @State rootT: number = 0
  @State addPath: string = ''
  @State fsPath: string = ''
  @State fsData: FsDirResp | null = null
  @State preview: FsReadResp | null = null
  @State previewName: string = ''
  @State busyAdd: boolean = false
  @State hoverKey: string = ''

  /** O3-12 K: 方法出口读 this.localeRev → 登记依赖(此前读 store.locale 非响应式, 切语言后检查器残留) */
  private L(key: string): string {
    const lc = this.localeRev >= 0 ? (AppStorage.get<string>('locale') ?? this.store.locale) : this.store.locale
    return t(key, lc === 'en' ? 'en' : 'zh')
  }

  aboutToAppear(): void {
    this.lastWsId = this.wsCurrent
    this.ensureLoaded()
  }

  private onHostReady(): void {
    this.ensureLoaded()
  }

  /** 当前工作区真的变了(Sidebar.doUseWs / 文件页菜单 / 添加工作区后切换): 置空触发根列表重载新工作区根
   *  (Windows App.tsx L506/L574 setFsData(null))。
   *  LOC-3F: AppStorage 同值写入也可能触发 @Watch, 且 Sidebar / 本页的 refreshWs 每次刷新都写 wsCurrent ——
   *  id 没变直接返回, 否则会话列表每刷新一次就把用户正在浏览的子目录拽回根目录。 */
  private onWsCurrent(): void {
    if (!wsSwitched(this.lastWsId, this.wsCurrent)) {
      return
    }
    this.lastWsId = this.wsCurrent
    this.fsData = null
    this.fsPath = ''
    this.preview = null
    // host 未就绪时不发请求: fsData 已置空, 留给 onHostReady → ensureLoaded 重载
    this.ensureLoaded()
  }

  /** 切到文件页签 / wsRev 变化 / host 变 ready: host ready 且未加载 → 拉工作区 + 根列表(Windows L931-937) */
  ensureLoaded(): void {
    if (!this.hostReady) {
      return
    }
    if (!this.wsLoaded) {
      // 工作区列表还没拉过: 先拉, 拉完再从当前工作区的根目录开始(根目录要知道当前工作区的路径)
      this.refreshWs().then((): void => {
        if (this.fsData === null) {
          this.loadFs(this.wsRootPath())
        }
      })
      return
    }
    if (this.fsData === null) {
      this.loadFs(this.wsRootPath())
    }
  }

  /** POL2(2027-01-01 真机): 当前工作区的根目录; 没有工作区 → ''(那时才列文件系统根, 占位才是「(选择工作区根)」)。
   *  直接读 AppStorage: 它是唯一的一份(refreshWs / Sidebar 写的就是这里), 不等 @StorageProp 传过来。 */
  private wsRootPath(): string {
    const items = AppStorage.get<WorkspaceInfo[]>('wsItems')
    const cur = AppStorage.get<string>('wsCurrent') ?? ''
    const list: WorkspaceInfo[] = Array.isArray(items) ? items : []
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === cur) {
        return list[i].path
      }
    }
    return ''
  }

  private async refreshWs(): Promise<void> {
    try {
      const resp = await this.store.api().getJson<Object>('/api/workspaces')
      const ws = guardWorkspacesResp(resp as Object)
      AppStorage.setOrCreate('wsLoaded', true)
      AppStorage.setOrCreate('wsCurrent', ws.current)
      AppStorage.setOrCreate('wsItems', ws.items)
      AppStorage.setOrCreate('wsRev', (AppStorage.get<number>('wsRev') ?? 0) + 1)
    } catch (e) {
      hilog.info(0xD002200, 'hmh', 'FilesPane.refreshWs failed: %{public}s', (e as Error).message)
    }
  }

  private async loadFs(path: string): Promise<void> {
    this.preview = null
    try {
      const resp = await this.store.api().getJson<Object>(fsQuery(path))
      const r = guardFsDir(resp as Object)
      if (r !== null) {
        this.fsData = r
        this.fsPath = r.path
      }
    } catch (e) {
      hilog.info(0xD002200, 'hmh', 'FilesPane.loadFs failed: %{public}s', (e as Error).message)
    }
  }

  private async openFile(path: string): Promise<void> {
    try {
      const resp = await this.store.api().getJson<Object>(fsReadQuery(path))
      const r = guardFsRead(resp as Object)
      if (r !== null) {
        this.preview = r
        this.previewName = r.rel !== '' ? r.rel : path
      }
    } catch (e) {
      hilog.info(0xD002200, 'hmh', 'FilesPane.openFile failed: %{public}s', (e as Error).message)
    }
  }

  /** 添加工作区(Windows addWorkspace L501-512): 空/非绝对路径不发; 失败 → toast「添加工作区失败:<err>」 */
  private async addWs(): Promise<void> {
    const p = this.addPath.trim()
    if (p === '' || this.busyAdd) {
      return
    }
    const req = new WsAddReq()
    req.path = p
    req.name = wsNameOf(p)
    this.busyAdd = true
    try {
      const resp = await this.store.api().postJson<Object>('/api/workspaces', req)
      const o = resp as Record<string, Object>
      if (o['ok'] === true) {
        this.addPath = ''
        this.fsData = null
        this.fsPath = ''
        await this.refreshWs()
        await this.loadFs(this.wsRootPath())
        // POL2(2027-01-01 真机): 添加成功不再无声 —— 提示一句, 并切到新加的这个(与「浏览…」选目录那条路一样; Windows 的浏览路径
        //   添加后同样选中它)。应答里带着新的工作区列表, 按路径认出它; 认不出(只刷新了列表)就只提示
        const rawItems: Object = o['items']
        const items: WorkspaceInfo[] = Array.isArray(rawItems) ? rawItems as WorkspaceInfo[] : []
        const want: string = p.replace(/[\\/]+$/, '').toLowerCase()
        let hit: string = ''
        for (let i = 0; i < items.length; i++) {
          if (String(items[i].path).replace(/[\\/]+$/, '').toLowerCase() === want) {
            hit = items[i].id
          }
        }
        toast(this.L('dock.addWsDone').replace('{n}', wsNameOf(p)), 'success')
        if (hit !== '' && hit !== this.wsCurrent) {
          AppStorage.setOrCreate('wsUseReq', hit)
          AppStorage.setOrCreate('wsUseRev', (AppStorage.get<number>('wsUseRev') ?? 0) + 1)
        }
      }
    } catch (e) {
      const msg = (e as Error).message
      toast(this.L('dock.addWsFailedPrefix') + msg, 'error')
    }
    this.busyAdd = false
  }

  /** 浏览…(Windows App.tsx L1207-1211 browse: pickDirectory → setWsAddPath, 只填入输入框不添加)
   *  LOC-3 D-14: 本机模式 = 系统目录选择器 URI 换算成真实路径后填入; 远程模式仍给说明(设备路径对电脑内核无意义) */
  private async browse(): Promise<void> {
    if (isLocalKernelUrl(this.store.baseUrl) === '') {
      toast(this.L('dock.browseHint'))
      return
    }
    const p = await pickDirectoryPath()
    if (p !== '') {
      this.addPath = p
    }
  }

  /** FIX-38: 弹出钮测量(窗口坐标)。globalPosition / size 在 update 周期可能为 NaN/undefined → 全部守卫 */
  private measureBtn(n: Area): void {
    const x = Number(n.globalPosition.x)
    const y = Number(n.globalPosition.y)
    const h = Number(n.height)
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(h)) {
      return
    }
    this.wsBtnL = x
    this.wsBtnT = y
    this.wsBtnB = y + h
  }

  /** FIX-38: 面板根 Stack 测量(窗口坐标)—— 菜单 .position 相对它 */
  private measureRoot(n: Area): void {
    const x = Number(n.globalPosition.x)
    const y = Number(n.globalPosition.y)
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return
    }
    this.rootL = x
    this.rootT = y
  }

  /** FIX-38: 菜单位置 = Windows ui/position.ts placeFloating(DEFAULT_SIDE: 按钮下方 +6、左缘对齐、视口留 8;
   *  下方放不下才翻上), 算出窗口坐标后换算成相对面板根 Stack 的 position。未测到按钮(globalPosition 0,0)时退回
   *  旧的 {4,22} 以免菜单飞到屏幕角落。 */
  private wsMenuPos(): Position {
    const items = this.wsItemsForMenu()
    const w = menuWidthFor(items, 264)   // POL3: 按实际宽度定位(带叉的菜单会加宽; 按 264 定位时叉那一列被裁在窗口外)
    const h = menuHeight(items)
    const vpH = Number.isFinite(this.winH) && this.winH > 0 ? this.winH : 748
    const vpW = Number.isFinite(this.winW) && this.winW > 0 ? this.winW : 1160
    if (this.wsBtnB <= 0) {
      const fallback: Position = { x: 4, y: 22 }
      return fallback
    }
    const p = placeMenuBelow(this.wsBtnL, this.wsBtnT, this.wsBtnB, w, h, vpW, vpH)
    const out: Position = { x: p.left - this.rootL, y: p.top - this.rootT }
    return out
  }

  /** POL4: 工作区菜单的可用高度(与 wsMenuPos 同一次定位的结果; 按钮还没量到时不限)—— 内容比它高时菜单里能滚 */
  private wsMenuMaxH(): number {
    if (this.wsBtnB <= 0) {
      return 0
    }
    const items = this.wsItemsForMenu()
    const vpH = Number.isFinite(this.winH) && this.winH > 0 ? this.winH : 748
    const vpW = Number.isFinite(this.winW) && this.winW > 0 ? this.winW : 1160
    return placeMenuBelow(this.wsBtnL, this.wsBtnT, this.wsBtnB, menuWidthFor(items, 264), menuHeight(items), vpW, vpH).maxH
  }

  /** 工作区菜单项(Windows L160: options = items.map(name); 选中 = useWorkspace) */
  private wsItemsForMenu(): MenuItem[] {
    const out: MenuItem[] = []
    const src = Array.isArray(this.wsItems) ? this.wsItems : []
    for (let i = 0; i < src.length; i++) {
      const cur = src[i].id === this.wsCurrent
      const m = new MenuItem()
      m.id = src[i].id
      m.label = src[i].name
      m.icon = cur ? 'folder-open' : 'folder'
      m.checked = cur
      m.meta = whereOfPath(src[i].path)   // POL2: 路径放得下就全显示, 放不下只显示所在位置的结尾
      // POL3: 行尾「移除」叉(网页版 .wsx 同款); 当前工作区那行照画但禁用(内核拒删当前工作区)
      m.removeAria = cur ? this.L('dock.wsRemoveOff') : this.L('dock.wsRemoveAria').replace('{n}', src[i].name)
      m.removeOff = cur
      out.push(m)
    }
    return out
  }

  /** LOC-F3l:全局快捷键一并关掉全部浮层时, 这个菜单也收起(与侧栏过滤菜单同理) */
  private onCloseAllReq(): void {
    if (this.wsMenuOpen) {
      this.wsMenuOpen = false
    }
  }

  /** 菜单选中 → 发 wsUseReq/wsUseRev(Sidebar.doUseWs 消费, 与工具栏 ▾ 同路); POL3: 行尾「移除」叉 → wsRemoveReq */
  private onMenuPick(): void {
    if (!this.wsMenuOpen) {
      return
    }
    this.wsMenuOpen = false
    const id = AppStorage.get<string>('wsReq') ?? ''
    if (id.startsWith(MENU_REMOVE_PREFIX)) {
      const rid = id.slice(MENU_REMOVE_PREFIX.length)
      if (rid !== '') {
        AppStorage.setOrCreate('wsRemoveReq', rid)
        AppStorage.setOrCreate('wsRemoveRev', (AppStorage.get<number>('wsRemoveRev') ?? 0) + 1)
      }
      return
    }
    if (id === '' || id === this.wsCurrent) {
      return
    }
    AppStorage.setOrCreate('wsUseReq', id)
    AppStorage.setOrCreate('wsUseRev', (AppStorage.get<number>('wsUseRev') ?? 0) + 1)
    // 重载由 onWsCurrent(wsCurrent @Watch)统一处理(与 Sidebar / 添加工作区同路)
  }

  private entries(): FsEntry[] {
    return fsRows(this.fsData)
  }

  private emptyKey(): string {
    return fsEmptyKey(this.fsData, this.hostReady)
  }

  private previewText(): string {
    if (this.preview === null) {
      return ''
    }
    return this.preview.binary ? this.L('dock.binary') : (this.preview.text ?? '')
  }

  // ================= 组「工作区」 =================
  @Builder
  wsGroup() {
    Column({ space: 6 }) {
      GroupHeading({ text: this.L('dock.groupWorkspace') })
      GroupCell({ content: () => { this.wsCell() } })
    }
    .width('100%')
    .flexShrink(0)
  }

  @Builder
  wsCell() {
    Column({ space: 0 }) {
      // O3-4 审查② = Windows FilesPane L160-166: 行 = 键标签「工作区」(callout label2) + 右对齐 PopupButton(不撑满)
      //   FIX-39: Inspector L160 用 PopupButton → .pop-up(app.css L113, **不是** .pop-up.sm — 检查器里没有元素在用 .sm):
      //   min-h 28, padding 0 8 0 12, gap 4, radius 8, body 13 label, border + bg-elevated + shadow-sm;
      //   结构 = 名称 + chevrons-up-down 12 label-secondary(Inspector L160 未传 icon → 无 folder 图标)。目标 bounds [992,134,146,28]
      Row({ space: 8 }) {
        Text(this.L('dock.groupWorkspace'))
          .fontSize(Metrics.fontCallout)
          .fontColor(this.tc(Th.c.label2))
          .maxLines(1)
          .flexShrink(0)
        Blank()
        Row({ space: 4 }) {
          Text(this.wsCurrentNameText())
            .fontSize(Metrics.fontBody)
            .fontColor(this.tc(Th.c.label))
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
            .constraintSize({ maxWidth: 200 })
          LucideIcon({ name: 'chevrons-up-down', side: 12, color: this.tc(Th.c.label2) })
        }
        .height(Metrics.controlH)
        .padding({ left: 12, right: 8 })
        .borderRadius(Metrics.radiusMd)
        .border({ width: 1, color: this.tc(Th.c.stroke) })   // FIX-40: Windows 0.5px 描边 → 1px 满色; 半透明 0.5 宽在 KaihongOS 被抗锯齿摊淡
        .backgroundColor(this.tc(Th.c.bgElevated))
        .shadow({ radius: Th.shadow('sm').radius, color: Th.shadow('sm').color, offsetX: 0, offsetY: Th.shadow('sm').offsetY } as ShadowOptions)
        .opacity(this.themeRev >= 0 ? 1 : 1)
        .accessibilityText(this.L('dock.wsSelectAria'))
        .id('tip-ws-picker')
        .onHover((h: boolean) => { tipHover('tip-ws-picker', this.L('dock.wsPickerTip'), h) })
        .onAreaChange((_o: Area, n: Area) => { this.measureBtn(n) })
        .onClick(() => {
          tipHide()
          this.wsMenuOpen = !this.wsMenuOpen
          // POL3: 打开时让侧栏重拉一次工作区列表(它发布 wsItems, 本菜单跟着新)
          if (this.wsMenuOpen) { AppStorage.setOrCreate('wsReloadRev', (AppStorage.get<number>('wsReloadRev') ?? 0) + 1) }
        })
      }
      .width('100%')
      .constraintSize({ minHeight: 30 })
      .padding({ left: 12, right: 10, top: 4, bottom: 4 })
      .alignItems(VerticalAlign.Center)
      // 添加行(.ws-add-row: gap 6, padding 4 10 6 12)
      Row({ space: 6 }) {
        // .text-field(app.css L133: 高 28, padding 0 8, 0.5 描边 separator, radius 6, bg-elevated 白底)+ .ws-add(panels.css L37: callout 等宽)— FIX-39
        TextInput({ text: this.addPath, placeholder: this.L('dock.addWsPh') })
          .id('tip-ws-add')   // O3-16: 结构导出用, 名 = Windows addWsAria「添加工作区路径」(parity-map ID_NAMES; placeholder 只是占位)
          .fontSize(Metrics.fontCallout)
          .fontColor(this.tc(Th.c.label))
          .placeholderColor(this.tc(Th.c.label3))
          .fontFamily(FontStack.mono)
          .backgroundColor(this.tc(Th.c.bgElevated))
          .border({ width: 1, color: this.tc(Th.c.stroke) })   // FIX-40: Windows 0.5px 描边 → 1px 满色; 半透明 0.5 宽在 KaihongOS 被抗锯齿摊淡
          .borderRadius(Metrics.radiusSm)
          .height(Metrics.inputH)
          .padding({ top: 0, bottom: 0, left: 8, right: 8 })   // LOC-F3p:上下显式写 0(省略时这个平台的默认值很大,高度不足 32 的输入框文字会被上下裁掉)
          .layoutWeight(1)
          .flexShrink(1)
          .accessibilityText(this.L('dock.addWsAria'))
          .onChange((v: string) => { this.addPath = v })
          .onSubmit(() => { this.addWs() })
        Row({ space: 6 }) {   // LOC-F3h:Windows app.css L61 .btn gap 6; Inspector.tsx L164 folder-plus 是默认 16(原先是 12 / 间距 4)
          LucideIcon({ name: 'folder-plus', side: 16, color: this.tc(Th.c.label) })
          Text(this.L('dock.browse'))
            .fontSize(Metrics.fontCallout)
            .fontColor(this.tc(Th.c.label))
        }
        .height(Metrics.controlH)   // Windows .btn.sm 在 .ws-add-row 里被拉伸到 28(与 .text-field 同高)— FIX-39
        .padding({ left: 8, right: 8 })
        .borderRadius(Metrics.radiusMd)
        .border({ width: 1, color: this.tc(Th.c.stroke) })   // FIX-40: Windows 0.5px 描边 → 1px 满色; 半透明 0.5 宽在 KaihongOS 被抗锯齿摊淡
        .backgroundColor(this.tc(Th.c.bgGroupedCell))
        // FIX-40: Windows .btn 自带 shadow-sm(与弹出钮同款)
        .shadow({ radius: Th.shadow('sm').radius, color: Th.shadow('sm').color, offsetX: 0, offsetY: Th.shadow('sm').offsetY } as ShadowOptions)
        .accessibilityText(this.L('dock.browseAria'))
        .id('tip-ws-browse')
        .onHover((h: boolean) => { tipHover('tip-ws-browse', this.L('dock.browseAria'), h) })
        .onClick(() => { tipHide(); this.browse() })
      }
      .width('100%')
      .padding({ left: 12, right: 10, top: 4, bottom: 6 })
    }
  }

  private wsCurrentNameText(): string {
    return wsCurrentName(this.wsCurrent, this.wsItems)
  }

  // ================= 组「文件」 =================
  @Builder
  fsGroup() {
    Column({ space: 6 }) {
      GroupHeading({ text: this.L('dock.files') })
      GroupCell({ content: () => { this.fsCell() } })
    }
    .width('100%')
    .flexShrink(0)
  }

  @Builder
  fsCell() {
    Column({ space: 0 }) {
      // 面包屑(.fs-crumbs: gap 8, padding 2 10 4 12, callout):路径在左(与下面文件行的左缘对齐)、「上级」钮在行的右端(Windows Inspector.tsx 的顺序 + .fs-path flex 1;POL1b)
      Row({ space: 8 }) {
        Text(this.fsPath === '' ? this.L('dock.wsRoot') : this.fsPath)
          .fontSize(Metrics.fontCallout)
          .fontColor(this.tc(Th.c.label2))
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
          .layoutWeight(1)
        Row({ space: 6 }) {   // LOC-F3h:Windows app.css L61 .btn gap 6(arrow-up 是 size 12, 不变)
          LucideIcon({ name: 'arrow-up', side: 12, color: this.tc(Th.c.label) })
          Text(this.L('dock.parent'))
            .fontSize(Metrics.fontCallout)
            .fontColor(this.tc(Th.c.label))
        }
        .height(Metrics.controlHSm)
        .padding({ left: 8, right: 8 })
        .borderRadius(Metrics.radiusMd)
        // LOC-F3h:这个钮是 .btn.ghost(app.css L72 border-color: transparent), 不描边 —— 原先照 .btn 画了 1px 描边, 禁用态看着像一颗灰胶囊(Windows 没有边)
        .opacity(this.upEnabled() ? 1 : 0.4)
        .accessibilityText(this.L('dock.parent'))
        .id('tip-fs-up')
        .onHover((h: boolean) => { tipHover('tip-fs-up', this.L('dock.parent'), h) })
        .onClick(() => {
          if (this.upEnabled()) {
            this.loadFs(this.fsData === null ? '' : this.fsData.parent)
          }
        })
      }
      .width('100%')
      .padding({ left: 12, right: 10, top: 2, bottom: 4 })
      .alignItems(VerticalAlign.Center)

      // 列表(.fs-list: max-h min(42vh, 460); .fs-row: min-h 26, padding 3 6 3 12, code 字号, accent 图标)
      if (this.entries().length > 0) {
        Scroll() {   // Windows .fs-list: max-h + overflow auto(独立滚动区; 内层 Column 不滚会裁掉后半列表)
        Column({ space: 0 }) {
          ForEach(this.entries(), (e: FsEntry) => {
            Row({ space: 6 }) {
              LucideIcon({ name: this.isDir(e) ? 'folder' : 'file', side: 16, color: this.tc(Th.c.accent) })
                .margin({ right: 4 })   // LOC-F3h:Windows Inspector.tsx L179/L182 默认 16 + .hmh-icon-flow 右外边距 4(.fs-row gap 6) → 文字在图标右 26
              Text(e.name)
                .fontSize(Metrics.fontCode)   // LOC-3H: Windows app.css L311 .fs-row = xs/18px 等宽 code 字体(原 fontCallout + 系统比例字体: p. 的点贴碗底, 读成「appjs」)
                .fontFamily(FontStack.mono)
                .fontColor(this.tc(Th.c.label))
                .maxLines(1)
                .textOverflow({ overflow: TextOverflow.Ellipsis })
                .layoutWeight(1)
            }
            .width('100%')
            .height(26)
            .padding({ left: 12, right: 6 })
            .borderRadius(Metrics.radiusMd)
            .backgroundColor(this.hoverKey === e.path ? this.tc(Th.c.fillTertiary) : Color.Transparent)
            .alignItems(VerticalAlign.Center)
            .onHover((h: boolean) => { this.hoverKey = h ? e.path : '' })
            .onClick(() => {
              if (this.isDir(e)) {
                this.loadFs(e.path)
              } else {
                this.openFile(e.path)
              }
            })
          }, (e: FsEntry) => e.path)
        }
        .width('100%')
        .padding({ bottom: 4 })
        }
        .width('100%')
        .constraintSize({ maxHeight: 320 })
        .scrollBar(BarState.Auto)
        .align(Alignment.TopStart)
        .edgeEffect(EdgeEffect.None)
      } else {
        Text(this.emptyKey() === '' ? this.L('dock.emptyDir') : this.L(this.emptyKey()))   // .empty-hint — FIX-39
          .fontSize(Metrics.fontBody)
          .lineHeight(Metrics.bodyLH)
          .fontColor(this.tc(Th.c.label2))
          .width('100%')
          .padding(16)
      }
    }
  }

  private isDir(e: FsEntry): boolean {
    if (this.fsData === null) {
      return false
    }
    const dirs = Array.isArray(this.fsData.dirs) ? this.fsData.dirs : []
    for (let i = 0; i < dirs.length; i++) {
      if (dirs[i].path === e.path) {
        return true
      }
    }
    return false
  }

  private upEnabled(): boolean {
    return this.fsData !== null && this.fsData.parent !== ''
  }

  // ================= 预览组 =================
  @Builder
  previewGroup() {
    Column({ space: 6 }) {
      Text(previewHead(this.previewName, this.previewSuffix()))   // .fs-preview-head(panels.css L45: callout 12/15, padding 0 4px — FIX-39 补行高)
        .fontSize(Metrics.fontCallout)
        .lineHeight(Metrics.calloutLH)
        .fontColor(this.tc(Th.c.label2))
        .maxLines(1)
        .textOverflow({ overflow: TextOverflow.Ellipsis })
        .width('100%')
        .padding({ left: 4, right: 4 })
      Scroll() {
        Text(this.previewText())
          .fontSize(Metrics.fontFootnote)
          .fontFamily(FontStack.mono)
          .fontColor(this.tc(Th.c.label))
          .width('100%')
          .copyOption(CopyOptions.LocalDevice)
      }
      .width('100%')
      .constraintSize({ maxHeight: 320 })
      .padding(10)
      .backgroundColor(this.tc(Th.c.bgGroupedCell))
      .borderRadius(Metrics.radiusCard)
      .scrollBar(BarState.Auto)
      .align(Alignment.TopStart)
    }
    .width('100%')
    .flexShrink(0)
  }

  private previewSuffix(): string {
    const lc = this.localeRev >= 0 ? (AppStorage.get<string>('locale') ?? this.store.locale) : this.store.locale
    return lc === 'en' ? ' (preview, 64KB limit)' : '(预览,64KB 上限)'
  }

  // ================= 主体 =================
  build() {
    Stack({ alignContent: Alignment.TopStart }) {
      Column({ space: 14 }) {
        if (this.wsLoaded) {
          this.wsGroup()
        }
        this.fsGroup()
        if (this.preview !== null) {
          this.previewGroup()
        }
      }
      .width('100%')
      .opacity(this.themeRev >= 0 ? 1 : 1)
      .opacity(this.localeRev >= 0 ? 1 : 1)
      .opacity(this.wsRev >= 0 ? 1 : 1)

      if (this.wsMenuOpen) {
        Column() {
          AppMenu({ items: this.wsItemsForMenu(), signalKey: 'wsReq', menuW: 264, maxH: this.wsMenuMaxH(), focusId: 'mk-files-ws', returnFocusId: 'tip-ws-picker', escCloses: true, onClose: () => { this.wsMenuOpen = false } })   // LOC-F3l:键盘导航;关掉后焦点回到工作区弹出钮;这个菜单不在根容器的层栈里 → Esc 自己关
        }
        .position(this.wsMenuPos())
        .zIndex(200)
      }
    }
    .width('100%')
    .onAreaChange((_o: Area, n: Area) => { this.measureRoot(n) })
  }
}
