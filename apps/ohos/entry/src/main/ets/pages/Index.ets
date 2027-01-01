/**
 * v3 主框架:三栏工作台(1:1 复刻 .app-shell grid: 264px | 1fr | 360px)
 *   titlebar 36px(☰ | HMH Desktop)
 *   Row[ Sidebar | WorkspacePane | DockPane ]
 *   设置=弹层(蓝本 cmdk.settings 480px 居中)
 * VM 1280×800 横屏 → ≥1100 三栏成立
 */
import { AppStore } from '../model/AppStore'
import { Sidebar } from './Sidebar'
import { WorkspacePane } from './WorkspacePane'
import { DockPane } from './DockPane'
import { Th, Metrics, Motion, FontStack } from '../theme/Theme'
import { font } from '@kit.ArkUI'
import { t } from '../model/I18n'
import { SettingsPage } from './SettingsPage'
import { Wizard } from './Wizard'
import { Toolbar } from '../components/Toolbar'
import { LucideIcon } from '../components/LucideIcon'
import { AppMenu, MenuItem, PlaceMenu, menuHeight, placeMenuPoint, MENU_REMOVE_PREFIX } from '../components/Menu'
import { whereOfPath } from '../model/DockFiles'
import { ComposerMenu } from '../components/ComposerMenu'
import { ProviderModelMenu } from '../components/ProviderModelMenu'
import { ModelMenuBox } from '../model/ProviderSetupView'
import { dispatchSetup, setupState } from '../components/ProviderSetup'
import { evPick } from '../model/ProviderPresets'
import { ToastStack, toast } from '../components/Toast'
import { TipHost, TipAnchor, tipHide } from '../components/Tooltip'
import { CommandPalette, ShortcutsPanel } from '../components/CmdkPanels'
import { LayerStack, resolveHotkey, Hotkey, KEY } from '../model/Cmdk'
import { focusBackTarget, dialogsClosed, focusBackId } from '../model/FocusHandoff'
import { modelChipLabel, isCurrentProvider } from '../model/SettingsBiz'
import { WinEnv } from '../model/WinEnv'
import { providerMeta, providerHasKey, modelMenuSource, cmpVersion, latestTag, URL_GITHUB_LATEST, URL_ATOMGIT_RELEASES, URL_GH_PROXY, URL_GHFAST, releasePageUrl, GITHUB_REPO, ATOMGIT_REPO, toolbarMenuOwnsPick, runBusy, installCommand, assetUrls, hapAssetName, looksLikeHap } from '../model/ToolbarBiz'
import { UpdateDialog } from '../components/UpdateDialog'
import { YieldFullLevel, yieldLevel, inspectorMerged } from '../model/ToolbarYield'
import { noteRootDown } from '../model/RootDown'
import { http } from '@kit.NetworkKit'
import { bundleManager } from '@kit.AbilityKit'
import { pasteboard } from '@kit.BasicServicesKit'
import { picker, fileIo } from '@kit.CoreFileKit'
import { WorkspaceInfo } from '../model/Types'
import { isLocalKernelUrl, pickDirectoryPath, addWorkspaceByPath } from '../model/PickDir'

@Entry
@Component
struct Index {
  @State activeId: string = ''
  @State locale: string = 'zh'
  @State @Watch('onSbVisChanged') sidebarOpen: boolean = true   // FIX-6: 工具栏侧栏钮 tooltip 随状态(收起/展开侧栏)
  @StorageProp('localeRev') @Watch('onLocaleRev') localeRev: number = 0
  @StorageProp('sseConnected') sseConnected: boolean = false
  /** POL5:设置层开 / 关也走对话框的焦点礼仪(同命令面板 / 快捷键面板的 onPanelsChange) */
  @StorageProp('settingsOpen') @Watch('onSettingsOpenChange') settingsOpen: boolean = false
  @StorageProp('openSessionRev') @Watch('onSessionOpened') openSessionRev: number = 0
  /** FIX-7: WorkspacePane 空态「新建会话」钮 → 信号回传(WP 无父引用; 与 openSessionReq 分键避免自激) */
  @StorageProp('newSessionRev') @Watch('onNewSessionReq') newSessionRev: number = 0
  // v6.1: 首启智能检测(向导+本地共享横幅)
  @StorageProp('wizardOpen') wizardOpen: boolean = false
  // LOC-F1: v6.1 firstRunOutcome / firstRunRev(@Watch onFirstRun)已移除 —— 探测链路无调用方、恒 keep; 首启判定见 aboutToAppear。
  // v7: 工具栏请求信号 + 自绘菜单(蓝本 §5.8 / §5.6)
  @StorageProp('tbRev') @Watch('onTbReq') tbRev: number = 0
  /** OUPD1(OH-B1): 更新对话框的四个状态(有新版 → 复制一行安装命令)。tag = 新版本 tag,repo = 这次检查命中的发布源,cur = 当前版本号 */
  @State updOpen: boolean = false
  @State updTag: string = ''
  @State updRepo: string = GITHUB_REPO
  @State updCur: string = ''
  /** OUPD2:安装包下载中(对话框主钮换成「正在下载…」且不响应;防重入) */
  @State updBusy: boolean = false
  /** LOC-F3u: 别的会话的审批提示条点「查看」→ 值 = 那个会话的 id */
  @StorageProp('toastOpenSession') @Watch('onToastOpenSession') toastOpenSession: string = ''
  @StorageProp('wpOpenSettingsRev') @Watch('onWpOpenSettings') wpOpenSettingsRev: number = 0   // LOC-F2a: 输入卡「去配置」→ 设置 › 模型服务
  @StorageProp('menuRev') @Watch('onMenuPick') menuRev: number = 0
  @StorageProp('themeRev') themeRev: number = 0
  /** O3-8: SettingsPage 关于页「检查更新…」信号 → Index 代跑 O3-2 B14 checkUpdate(与 ⋯ 菜单同路径, 结果 Toast) */
  @StorageProp('updateReqRev') @Watch('onUpdateReq') updateReqRev: number = 0
  /** O3-17: 取证通道 aa start --ps hmhPanel palette|shortcuts|toast(仅证据截图用; EntryAbility 写 panelReq + panelReqRev) */
  @StorageProp('panelReqRev') @Watch('onPanelReq') panelReqRev: number = 0
  /** FIX-4: 主题取值出口(方法体内读 this.themeRev → ArkUI 运行时把该属性登记为依赖; themeRev 变 → 此处重算)。
   *  根节点的 .opacity(themeRev) 挂钩不会传给子节点; getter 出口在本平台冷启动即崩(TypeError)——一律方法出口。 */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }
  @State modelMenuOpen: boolean = false
  @State moreMenuOpen: boolean = false
  /** FIX-8(④): ⋯ 菜单的子菜单(AppMenu subHostKey='moreSub' 发布): id / 顶部 y(菜单容器内) */
  @StorageLink('moreSubId') moreSubId: string = ''
  @StorageLink('moreSubY') moreSubY: number = 0
  @StorageProp('moreSubKb') moreSubKb: boolean = false   // LOC-F3l:「语言 ▸」子菜单是不是键盘展开的(→ / Enter 才高亮首项并拿焦点)
  // v7 O3-2: 工具栏分裂钮 ▾ 工作区菜单 / 标题旁文档菜单(蓝本 §5.6 自绘, Index 统一渲染)
  @State wsMenuOpen: boolean = false
  @State docMenuOpen: boolean = false
  // O3-17: 会话操作菜单 x 跟随钮(Windows Menu anchor={doc.anchor} 动态; 标题宽度随会话名变化)
  @State docMenuX: number = 236
  /** FIX-12(①): 侧栏会话行右键/长按菜单由本页顶层渲染(Windows Menu createPortal + placeFloating 钳位): Sidebar 写 sideCtxRev,
   *  本页算钳位后 position; 选中仍走 ctxMenuReq + menuRev → Sidebar.onSideMenuPick; 关闭经 sideCtxOpen=false。 */
  @StorageProp('sideCtxOpen') sideCtxOpen: boolean = false
  @StorageProp('sideCtxRev') @Watch('onSideCtx') sideCtxRev: number = 0
  @State sideCtxPlace: PlaceMenu = new PlaceMenu()
  @State sideCtxItems: MenuItem[] = []
  /** FIX-12(①): 侧栏工作区菜单(同款裁切修复; 锚 8,88 → 钳位后不变, 只是层级到中栏之上) */
  @StorageProp('sideWsOpen') sideWsOpen: boolean = false
  @StorageProp('sideWsRev') @Watch('onSideWs') sideWsRev: number = 0
  @State sideWsPlace: PlaceMenu = new PlaceMenu()
  @State sideWsItems: MenuItem[] = []
  /** LOC-3J: 输入区「+」菜单(照 FIX-12(②) 先例挪到本页根层渲染, components/ComposerMenu.ets)。
   *  开合 = AppStorage 'composerMenuOpen'(Composer 的「+」钮也读写它); 位置 = Composer 在点「+」时用
   *  TipAnchor.byId('tip-composer-add') 取钮左上角后写 composerMenuX / composerMenuY(已是本页根层坐标, 直接 .position)。
   *  选中: onPick → composerMenuPick + composerMenuRev(信号 + 计数, 同 sideCtx)→ Composer 仍调原 onToggleAt / onUpload / onFolder。
   *  与其它菜单同一机制: anyMenuOpen(透明遮罩) / syncLayers(Esc 层栈) / closeLayer / closeMenus / closeAllLayers(Ctrl+N / Ctrl+B / Ctrl+I / Ctrl+F 等动作前)。
   *  Ctrl+K / Ctrl+/ 开面板不关菜单(Windows openCmdk 只关设置页与彼此): 面板开在菜单上面, Esc 先关面板、再关菜单。 */
  @StorageLink('composerMenuOpen') composerMenuOpen: boolean = false
  @StorageProp('composerMenuX') composerMenuX: number = 0
  @StorageProp('composerMenuY') composerMenuY: number = 0
  /** LOC-F3m: 配置模型服务里的「模型」下拉(照上面「+」菜单的先例画在根层, components/ProviderModelMenu.ets;表单在设置页的滚动区 /
   *  向导的卡片里, 画在自己身上会被裁)。开合 = AppStorage 'pvMenuOpen'(ProviderSetup 的, 双向);位置 / 高度上限 / 条目在打开的那一刻
   *  由 ProviderSetup 写进 AppStorage(pvMenuBox / pvMenuItems / pvMenuRev), 这里跟着抄一份。选中: AppMenu 写 pvMenuPick 再把 menuRev 加一,
   *  ProviderSetup 只认自己开着的那一次。与其它菜单同一机制: anyMenuOpen / syncLayers / closeLayer / closeMenus / closeAllLayers。 */
  @StorageLink('pvMenuOpen') pvMenuOpen: boolean = false
  @StorageProp('pvMenuRev') @Watch('onPvMenu') pvMenuRev: number = 0
  @State pvMenuBox: ModelMenuBox = new ModelMenuBox()
  @State pvMenuItems: MenuItem[] = []
  @StorageProp('wsItems') wsItems: WorkspaceInfo[] = []
  @StorageProp('wsCurrent') wsCurrent: string = ''
  @StorageProp('activeSessionId') tbActiveId: string = ''
  // v7 O3-7 F4/F5: 命令面板(Ctrl+K)/ 快捷键面板(Ctrl+/); Esc 层栈(Windows ui/layers.ts 后开先关)
  @State @Watch('onPanelsChange') cmdkOpen: boolean = false   // LOC-F3l:面板开 / 关的时候通知底下的菜单
  @State @Watch('onPanelsChange') shortcutsOpen: boolean = false
  private layers: LayerStack = new LayerStack()
  /** POL5(model/FocusHandoff.ets):这一串对话框打开之前哪个输入框拿着焦点('composer' | 'search' | '');三个对话框全关了才按它还焦 */
  private focusBack: string = ''
  /** POL5:还焦的那一拍还没到(别重复排) */
  private focusRestorePending: boolean = false
  /** POL5b:输入区聚焦时 Ctrl+/ 与 Ctrl+, 不走按键事件(平台把它们当一次字符插入),Composer 在 onWillInsert 拦下后从这里进来 */
  @StorageProp('insertHotkeyRev') @Watch('onInsertHotkey') insertHotkeyRev: number = 0
  /** O3-7 C1/C10: 侧栏键盘信号(聚焦搜索框 / 列表 ↑↓ / 打开); Sidebar 经 @StorageProp sbKeyReq 消费 */
  @State sbKeyReq: string = ''
  @State sbKeyRev: number = 0
  /** 输入框是否有焦点(纯字母键不抢; Windows 根 onKey 只处理 Ctrl 组合与 Esc, 本平台额外守卫) */
  @StorageProp('sbSearchFocused') sbSearchFocused: boolean = false


  @State checking: boolean = false
  // v7 O3-6 F3: Toast 栈由 ToastStack 自己监听 toastRev(组件内 onRev), Index 不再持 toast 状态
  @StorageProp('toastRev') toastRev: number = 0
  // v7 O3-6 F7: 连接引导卡(Windows App.tsx L365 runtimeDismissed 取反; 演示徽章 / 首启打开)
  @State guideOpen: boolean = false
  /** POL1a(Windows app.css .runtime-guide-details):指引卡里折叠的「详情」, 默认收起 */
  @State guideDetailOpen: boolean = false
  @State showBanner: boolean = false
  // v7 O3-1 (对照表 A9/A11): ≤820 侧栏覆盖式抽屉(Windows 基准 drawerOpen, 窄窗开关 = 开合抽屉); 检查器开合(dockOpen, 会话内不持久化, 同 Windows)
  @State @Watch('onSbVisChanged') drawerOpen: boolean = false   // FIX-6: 同上(窄窗 = 开/关抽屉)
  @StorageProp('dockOpen') dockOpen: boolean = true
  @State winH: number = 644   // 三栏区实高(40vh = (winH + 工具栏 52) × 0.4)
  @State winW: number = 1280
  /** POL1b:设置页报来的「页头 + 内容」实高(0 = 还没量到);设置面板的高度跟着它走 */
  @StorageProp('settingsInnerH') sheetInnerH: number = 0
  private store: AppStore = AppStore.get()

  /** O3-12 K: localeRev 变化(设置页切语言 / 冷启动 prefs 就绪 / 系统语言)→ 重读 AppStorage */
  private onLocaleRev(): void {
    this.locale = AppStorage.get<string>('locale') ?? this.store.locale
  }

  aboutToAppear(): void {
    // FIX-28: 随包等宽字体 JetBrains Mono。KaihongOS 实证(探针 v8/v9, docs/FONTS.md): familySrc 必须
    //   resource://RAWFILE/… 前缀才生效; 注册名只能单名引用(FontStack.mono)。注册失败 → 全部等宽处回落
    //   系统 monospace(本机同为 ~7.3px/字符, 度量相近), 不抛错不崩。
    try {
      font.registerFont({ familyName: FontStack.monoFamily, familySrc: FontStack.monoSrc })
      console.info('HMH Desktop font registered: ' + FontStack.monoFamily)
    } catch (e) {
      FontStack.mono = FontStack.monoFallback
      console.error('HMH Desktop font register failed (Index): ' + JSON.stringify(e))
    }
    this.locale = AppStorage.get<string>('locale') ?? this.store.locale
    // Sidebar 的 openSession 经 AppStorage 传递
    AppStorage.setOrCreate('settingsOpen', false)
    AppStorage.setOrCreate('dockOpen', true)
    AppStorage.setOrCreate('winActive', true)
    if (!AppStorage.has('wizardOpen')) {
      AppStorage.setOrCreate('wizardOpen', false)   // LOC-F1: 只建键不覆盖 —— 覆盖会关掉 prefs 回调(可能先到)打开的向导
    }
    this.publishSbVis()   // FIX-6
    // LOC-F1: 首启自动向导的判定在 EntryAbility(initPrefs.then, prefs 就绪后)—— 本系统 loadContent 不等 initPrefs,
    //   这里读到的是 @State 初值, 判定会是竞态(取消向导后二次冷启动重弹, 实机复现)。此处不写 wizardOpen。
    this.showBanner = false
  }

  /** v7 O3-6 F3: Toast 经 ToastStack(顶部居中 · 工具栏下 8 · 最多 3 个 · 悬停暂停); 默认 4s(Windows DURATION_MS) */
  private showToast(text: string, kind: string, durationMs: number = 4000): void {
    toast(text, kind, durationMs)
  }

  /** OUPD1(OH-B1): 把安装命令写进系统粘贴板(写法照 pages/Wizard.ets 复制 PC_CMD 的那一段);成功返回 true,失败(抛错)返回 false */
  private async copyInstallCommand(): Promise<boolean> {
    try {
      const data = pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, installCommand(this.updRepo, this.updTag))
      await pasteboard.getSystemPasteboard().setData(data)
      return true
    } catch (e) {
      return false
    }
  }

  /** OUPD1「复制安装命令」: 成功 → 关对话框 + toast; 失败 → toast, 对话框不关 */
  private async onUpdCopy(): Promise<void> {
    if (await this.copyInstallCommand()) {
      this.updOpen = false
      this.showToast(this.L('upd.copied'), 'ok', 5000)
    } else {
      this.showToast(this.L('upd.copyFail'), 'error', 4000)
    }
  }

  /** OUPD1「打开终端」: 先把命令写进粘贴板(成功才继续), 再拉起系统「终端」(com.kaihong.terminal / entry / EntryAbility, root shell);
   *  成功 → 关对话框 + toast upd.copied; 失败 → 对话框不关 + toast upd.noTerm。别的应用能不能拉起终端, 监督者没测过 —— 取证项 */
  private async onUpdOpenTerminal(): Promise<void> {
    if (!(await this.copyInstallCommand())) {
      this.showToast(this.L('upd.copyFail'), 'error', 4000)
      return
    }
    const c = WinEnv.ctx
    if (c === null) {
      this.showToast(this.L('upd.noTerm'), 'error', 4000)
      return
    }
    c.startAbility({ bundleName: 'com.kaihong.terminal', abilityName: 'EntryAbility', moduleName: 'entry' })
      .then(() => {
        this.updOpen = false
        this.showToast(this.L('upd.copied'), 'ok', 5000)
      })
      .catch((e: object) => {
        console.warn('startAbility terminal: ' + JSON.stringify(e))
        this.showToast(this.L('upd.noTerm'), 'error', 4000)
      })
  }

  /** OUPD2:取一个地址上的安装包;任何失败(非 200 / 抛错 / 小得不像安装包)返回 null(换下一个地址) */
  private async fetchAsset(url: string): Promise<ArrayBuffer | null> {
    const h = http.createHttp()
    try {
      const resp = await h.request(url, {
        method: http.RequestMethod.GET,
        connectTimeout: 10000,
        readTimeout: 120000,
        expectDataType: http.HttpDataType.ARRAY_BUFFER
      })
      const buf = resp.result as ArrayBuffer
      if (!looksLikeHap(resp.responseCode, buf.byteLength)) {
        return null
      }
      return buf
    } catch (e) {
      return null
    } finally {
      h.destroy()
    }
  }

  /** OUPD2「下载安装包」(主路径): 应用自己把安装包取回来(命中的发布源 → 另一家兜底)→ 系统「保存」对话框(默认「下载」)→ 写进去。
   *  成功 → 关对话框 + toast upd.saved(告诉用户去「文件管理 → 下载」双击); 全部地址失败 / 写不进去 → 对话框不关 + toast upd.dlFail;
   *  用户在保存对话框里取消 → 什么都不做(返回空数组或抛错都算取消)。写法照 model/ExportBiz.ets 导出会话的那一段。 */
  private async onUpdDownload(): Promise<void> {
    if (this.updBusy) {
      return
    }
    const c = WinEnv.ctx
    if (c === null) {
      this.showToast(this.L('upd.dlFail'), 'error', 5000)
      return
    }
    this.updBusy = true
    let got: ArrayBuffer | null = null
    for (const u of assetUrls(this.updRepo, this.updTag)) {
      got = await this.fetchAsset(u)
      if (got !== null) {
        break
      }
    }
    this.updBusy = false
    if (got === null) {
      this.showToast(this.L('upd.dlFail'), 'error', 5000)
      return
    }
    const data: ArrayBuffer = got
    const name = hapAssetName(this.updTag)
    try {
      const docPicker = new picker.DocumentViewPicker(c)
      const uris = await docPicker.save({
        newFileNames: [name],
        fileSuffixChoices: ['安装包(.hap)'],
      } as picker.DocumentSaveOptions)
      if (!Array.isArray(uris) || uris.length === 0 || typeof uris[0] !== 'string' || uris[0] === '') {
        return   // 用户取消: 静默
      }
      try {
        const f = fileIo.openSync(uris[0], fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC)
        fileIo.writeSync(f.fd, data)
        fileIo.closeSync(f)
      } catch (we) {
        this.showToast(this.L('upd.dlFail'), 'error', 5000)
        return
      }
      this.updOpen = false
      this.showToast(this.L('upd.saved').replace('{n}', name), 'ok', 9000)
    } catch (e) {
      // 选择器抛错: 多半是用户取消(本系统上取消也会抛); 不提示
    }
  }

  /** OUPD1「打开发布页」: 系统浏览器打开这次命中的发布源的发布页 */
  private onUpdOpenRelease(): void {
    const c = WinEnv.ctx
    const url = releasePageUrl(this.updRepo)
    this.updOpen = false
    if (c !== null) {
      c.openLink(url).catch((e: object) => console.warn('openLink: ' + JSON.stringify(e)))
    }
  }

  /** LOC-F3u(Windows App.tsx L302 openSessionRef.current(env.sessionId)): 别的会话的审批提示条点「查看」→ 切到那个会话(与侧栏点行同一条路) */
  private onToastOpenSession(): void {
    const id = this.toastOpenSession
    AppStorage.setOrCreate('toastOpenSession', '')   // 清掉: 同一个会话再来一条提示时才会再触发
    if (id === '') {
      return
    }
    this.activeId = id
    this.store.startSse(id)
    if (this.drawerOpen) {
      this.drawerOpen = false
    }
    AppStorage.setOrCreate('openSessionReq', id)
    AppStorage.setOrCreate('openSessionRev', (AppStorage.get<number>('openSessionRev') ?? 0) + 1)
  }

  /** LOC-F2a: WorkspacePane(输入卡的「去配置」)请 Index 打开设置层并选「模型服务」页签(设置层由 Index 管; 同 tbReq 的 'approval' 那条) */
  private onWpOpenSettings(): void {
    AppStorage.setOrCreate('settingsOpen', true)
    AppStorage.setOrCreate('settingsTab', 'providers')
    AppStorage.setOrCreate('settingsTabRev', (AppStorage.get<number>('settingsTabRev') ?? 0) + 1)
    this.modelMenuOpen = false
    this.moreMenuOpen = false
    // OKEY5:从「还没有配置模型服务 · 去配置」进来时还没选服务商 → 默认选中智谱 GLM(第一张免费卡片, 来路 'free');
    //   已选过(用户点过卡片 / chip, 或上次填了一半)→ 不动。设置页不另外聚焦密钥框(面板的焦点归设置页自己的规矩管)
    if (setupState().pickedId === null) {
      dispatchSetup(evPick('zhipu', 'free'))
    }
  }

  /** v7: 工具栏信号消费(Toolbar 只发信号, 业务在此分发) */
  private onTbReq(): void {
    const k = AppStorage.get<string>('tbReq') ?? ''
    // v7 O3-2: 任一新菜单打开前先收起其它菜单(Windows 点击外部/互斥关闭)
    this.wsMenuOpen = false
    this.docMenuOpen = false
    this.closeSideCtx()
    this.sideWsOpen = false
    if (k === 'wsMenu') {
      this.wsMenuOpen = true
      this.modelMenuOpen = false
      this.moreMenuOpen = false
      // POL3: 打开时重拉一次工作区列表(别处刚加的 / 刚移除的工作区, 不等下一次会话刷新就能看到; 2027-01-01 真机: 经接口加完立刻打开, 菜单里没有)
      AppStorage.setOrCreate('wsReloadRev', (AppStorage.get<number>('wsReloadRev') ?? 0) + 1)
      return
    }
    if (k === 'docMenu') {
      const da = TipAnchor.byId('tip-doc')
      if (da !== null && da.w > 0) { this.docMenuX = da.x }
      this.docMenuOpen = true
      this.modelMenuOpen = false
      this.moreMenuOpen = false
      return
    }
    if (k === 'demo') {
      // B5: 演示模式胶囊 → 打开连接引导卡(Windows App.tsx L1050 reopenGuide → runtimeDismissed=false)
      this.guideDetailOpen = false   // 每次打开都从收起开始(Windows 每次重挂 <details>)
      this.guideOpen = true
      return
    }
    if (k === 'inspector') {
      // B12: 检查器开关真正开合右栏(dockOpen 驱动 if 渲染)
      AppStorage.setOrCreate('dockOpen', !(AppStorage.get<boolean>('dockOpen') ?? true))
      this.modelMenuOpen = false
      this.moreMenuOpen = false
      return
    }
    if (k === 'settings' || k === 'approval') {
      AppStorage.setOrCreate('settingsOpen', true)
      if (k === 'approval') {
        // FIX-3 B10: 自动批准徽章 → 设置·审批分区(SettingsPage 滚到 approval; 页签本体 O3-8)
        AppStorage.setOrCreate('settingsTab', 'approval')
        AppStorage.setOrCreate('settingsTabRev', (AppStorage.get<number>('settingsTabRev') ?? 0) + 1)
      } else {
        AppStorage.setOrCreate('settingsTab', '')
      }
      this.modelMenuOpen = false
      this.moreMenuOpen = false
      return
    }
    if (k === 'more') {
      this.moreMenuOpen = !this.moreMenuOpen
      this.modelMenuOpen = false
      return
    }
    if (k === 'sidebar') {
      // A9: 窄窗(≤820)= 开合覆盖式抽屉; 宽窗 = 收展(与 Windows toggleSidebar 同语义)
      if (this.isNarrow()) {
        this.drawerOpen = !this.drawerOpen
        return
      }
      this.sidebarOpen = !this.sidebarOpen
    } else if (k === 'new') {
      this.newSessionLayer()   // FIX-7: 工具栏「新建会话」主钮(此前只发无人消费的信号 = 空操作)
    } else if (k === 'model') {
      this.modelMenuOpen = !this.modelMenuOpen
      this.moreMenuOpen = false
    } else if (k === 'stop') {
      AppStorage.setOrCreate('wpReq', 'stop')
      AppStorage.setOrCreate('wpRev', (AppStorage.get<number>('wpRev') ?? 0) + 1)
    }
  }

  /** v7 O3-1: 断点(Windows 基准 max-width 1100 / 820, 以内容区宽计) */
  private isNarrow(): boolean {
    return this.winW <= 820
  }

  /** FIX-6: 侧栏可见性 / 抽屉 / 窄窗 → AppStorage(Toolbar.tipSidebar 现算, Windows Toolbar.tsx L85-88) */
  private publishSbVis(): void {
    AppStorage.setOrCreate('sbVisible', this.sidebarOpen)
    AppStorage.setOrCreate('drawerOpen', this.drawerOpen)
    AppStorage.setOrCreate('sbNarrow', this.isNarrow())
  }

  private onSbVisChanged(): void {
    this.publishSbVis()
  }

  private dockAtBottom(): boolean {
    return this.winW <= 1100
  }

  /** A9: 抽屉宽 280 / 最大 82% 窗宽(Windows 基准 width 280px; max-width 82vw) */
  private drawerW(): number {
    const m = this.winW * 0.82
    return m < 280 ? Math.floor(m) : 280
  }

  /** A9: 窄窗抽屉下选完会话即收起(Windows openSession → setDrawerOpen(false)) */
  private onSessionOpened(): void {
    // POL1d:store.openLocalSession 新开的会话(本地占位 'web-' id)设为当前会话 —— 「空状态下直接发送」时侧栏 / 工具栏标题 / 检查器跟着切到它
    const opened = AppStorage.get<string>('openSessionReq') ?? ''
    if (opened.startsWith('web-') && opened !== this.activeId) {
      this.activeId = opened
    }
    if (this.drawerOpen) {
      this.drawerOpen = false
    }
  }

  /** FIX-7: WorkspacePane 空态「新建会话」钮 → 与工具栏主钮 / ⋯ 菜单 / Ctrl+N 同一入口 */
  private onNewSessionReq(): void {
    this.newSessionLayer()
  }

  /** v7 O3-2: 工具栏菜单选中项。LOC-3G: 先判归属 —— Menu.pick 对所有 AppMenu 一视同仁地 menuRev++, 而这里只盯
   *  menuRev、读 menuReq, 此前没有归属判断: 别处点菜单(文件页弹出菜单 wsReq / 侧栏会话 ctxMenuReq / 侧栏工作区
   *  wsSideReq / 侧栏筛选 sideMenuReq)会把 menuReq 里残留的上一次工具栏动作重放一遍(实测: 文件页菜单切工作区后
   *  又弹一次系统目录选择器, 因为上次点过「添加工作区…」)。判据 = 「菜单开着」(Sidebar.onSideMenuPick /
   *  FilesPane.onMenuPick 同一做法), 只看用 menuReq 的这四个菜单(anyMenuOpen() 含 sideCtx / sideWs, 不能用)。
   *  Menu.pick 先写 signalKey 再 menuRev++, 菜单此时仍开着 → 自己的点击不会被误挡。处理后清 menuReq(Sidebar 的做法)。 */
  private onMenuPick(): void {
    if (!toolbarMenuOwnsPick(this.wsMenuOpen, this.docMenuOpen, this.modelMenuOpen, this.moreMenuOpen)) {
      return
    }
    const v = AppStorage.get<string>('menuReq') ?? ''
    this.modelMenuOpen = false
    this.moreMenuOpen = false
    this.wsMenuOpen = false
    this.docMenuOpen = false
    AppStorage.setOrCreate('menuReq', '')
    this.runMenuReq(v)
  }

  private runMenuReq(v: string): void {
    if (v.startsWith('model:')) {
      AppStorage.setOrCreate('wpReq', v)
      AppStorage.setOrCreate('wpRev', (AppStorage.get<number>('wpRev') ?? 0) + 1)
      return
    }
    // ---- POL3: 工作区行尾「移除」叉 → wsRemoveReq / wsRemoveRev(Sidebar.doRemoveWs 消费, 与切换同路) ----
    if (v.startsWith(MENU_REMOVE_PREFIX)) {
      const rid = v.slice(MENU_REMOVE_PREFIX.length)
      if (rid.startsWith('ws:')) {
        AppStorage.setOrCreate('wsRemoveReq', rid.slice(3))
        AppStorage.setOrCreate('wsRemoveRev', (AppStorage.get<number>('wsRemoveRev') ?? 0) + 1)
      }
      return
    }
    // ---- B2 工作区菜单: 选中工作区 → Sidebar.doUseWs(切换 + 新建会话 = Windows newSessionIn) ----
    //   添加(Windows addWorkspaceBrowse L590-607): 本机模式 = 目录选择器 → 换算真实路径 → 添加 → 切到该工作区;
    //   远程模式(演示 / 内核在电脑上): 设备路径对内核无意义 → 仍给说明(对照表 D-14)
    if (v.startsWith('ws:')) {
      const id = v.slice(3)
      if (id === 'add') {
        void this.addWorkspaceByPick()
      } else {
        AppStorage.setOrCreate('wsUseReq', id)
        AppStorage.setOrCreate('wsUseRev', (AppStorage.get<number>('wsUseRev') ?? 0) + 1)
      }
      return
    }
    // ---- v7 O3-2 B4 文档菜单: 重命名 / 导出 Markdown / 归档(复用 Sidebar 右键菜单执行链 ctxMenuReq + ctxForId) ----
    if (v === 'doc:rename' || v === 'doc:export' || v === 'doc:archive') {
      const act = v.slice(4)
      AppStorage.setOrCreate('tbDocForId', this.tbActiveId)
      AppStorage.setOrCreate('tbDocAct', act)
      AppStorage.setOrCreate('tbDocRev', (AppStorage.get<number>('tbDocRev') ?? 0) + 1)
      return
    }
    // ---- B13 ⋯ 菜单(顺序/文案严格同 Windows moreEntries) ----
    if (v === 'more:new') {
      this.newSessionLayer()   // FIX-7: ⋯ 菜单「新建会话」(此前只发无人消费的信号 = 空操作)
    } else if (v === 'settings' || v === 'about') {
      // 「关于」= 打开设置并切到关于页签(六页签 O3-8; 现先打开设置)
      AppStorage.setOrCreate('settingsOpen', true)
      if (v === 'about') {
        AppStorage.setOrCreate('settingsTab', 'about')
      }
    } else if (v === 'shortcuts') {
      this.openShortcuts()   // O3-7 F5(Windows ⋯ 菜单「键盘快捷键」→ openShortcuts)
    } else if (v === 'toggle-inspector') {   // LOC-F3t:并进 ⋯ 菜单的检查器钮 —— 与工具栏上那个钮同一个动作(命令面板的同一条命令)
      this.runCommand(v)
    } else if (v === 'remote') {
      // 「手机远程控制」= 打开检查器并切到远程页签
      this.openDockTab('remote')   // O3-7: DockPane 现消费 dockTabReq(此前 dockTab 无人消费, 切页签无效)
    } else if (v === 'lang:zh' || v === 'lang:en') {
      const nl = v.slice(5)
      this.locale = nl
      this.store.saveLocale(nl)
    } else if (v === 'checkupdate') {
      this.checkUpdate()
    } else if (v === 'quit') {
      // 「退出」= 关闭应用(window.close() 同义)
      const c = WinEnv.ctx
      if (c !== null) {
        c.terminateSelf().catch((e: object) => console.warn('terminateSelf: ' + JSON.stringify(e)))
      }
    } else if (v === 'theme') {
      const cur = AppStorage.get<string>('themePref') ?? 'light'   // O2-e: 走 saveTheme 持久化
      this.store.saveTheme(cur === 'dark' ? 'light' : 'dark')
    }
  }

  /** LOC-3 D-14: 工具栏 ▾ 菜单「添加工作区…」= Windows addWorkspaceBrowse —— 选目录 → 添加 → 切到该工作区(新会话);
   *  失败 Toast「添加工作区失败:<e>」(Windows sidebar.wsAddFailed) */
  private async addWorkspaceByPick(): Promise<void> {
    if (isLocalKernelUrl(this.store.baseUrl) === '') {
      this.showToast(this.L('tb.wsAddHint'), 'info')
      return
    }
    const p = await pickDirectoryPath()
    if (p === '') {
      return
    }
    const r = await addWorkspaceByPath(this.store, p)
    if (!r.ok) {
      this.showToast(this.L('dock.addWsFailedPrefix') + r.error, 'error')
      return
    }
    if (r.id !== '') {
      AppStorage.setOrCreate('wsUseReq', r.id)
      AppStorage.setOrCreate('wsUseRev', (AppStorage.get<number>('wsUseRev') ?? 0) + 1)
    }
  }

  // ================= v7 O3-2 B14 更新检查(平台差异 D-3; Windows updater-channels 同源同序) =================
  /** O3-8: SettingsPage 关于页发 updateReq='check' → 复用 B14 更新检查 */
  private onUpdateReq(): void {
    if (AppStorage.get<string>('updateReq') !== 'check') { return }
    AppStorage.setOrCreate('updateReq', '')
    this.checkUpdate()
  }

  /** O3-17 取证: 按 want 参数 hmhPanel 打开命令面板 / 快捷键面板 / 发一条与 Windows 导出同文案的 Toast */
  private onPanelReq(): void {
    const p = AppStorage.get<string>('panelReq') || ''
    AppStorage.setOrCreate('panelReq', '')
    if (p === 'palette') {
      this.openCmdk()
    } else if (p === 'shortcuts') {
      this.openShortcuts()
    } else if (p === 'toast') {
      // 取证: 停留 9s, 保证 dumpLayout + 截图在胶囊消失前完成(正常路径仍 4s)
      toast(this.L('tb.modelSwitched').replace('{m}', 'fake-m'), 'info', 9000)
    }
  }

  /** 读 AppScope/app.json5 versionName(bundleManager), 与发布源最新 Release 比对 */
  private async checkUpdate(): Promise<void> {
    if (this.checking) {
      return
    }
    this.checking = true
    let cur = ''
    try {
      const bi = await bundleManager.getBundleInfoForSelf(bundleManager.BundleFlag.GET_BUNDLE_INFO_DEFAULT)
      cur = bi.versionName
    } catch (e) {
      cur = '0.0.0'
    }
    // 通道顺序同 Windows CHECK_CHANNELS: GitHub 直连 → AtomGit → gh-proxy → ghfast
    const channels: string[] = [URL_GITHUB_LATEST, URL_ATOMGIT_RELEASES, URL_GH_PROXY, URL_GHFAST]
    let latest = ''
    let repo = GITHUB_REPO
    for (let i = 0; i < channels.length && latest === ''; i++) {
      const r = await this.fetchTag(channels[i])
      if (r !== '') {
        latest = r
        if (channels[i] === URL_ATOMGIT_RELEASES) {
          repo = ATOMGIT_REPO
        }
      }
    }
    this.checking = false
    if (latest === '') {
      this.showToast(this.L('tb.updateFail'), 'error')
      return
    }
    if (cmpVersion(latest, cur) > 0) {
      // OUPD1(OH-B1): 有新版 → 只开「复制一行安装命令」对话框(标题带新版本号、正文带当前版本号;深开鸿没有应用内装包接口)。
      //   不再同时弹提示条:对话框已经把话说完, 提示条叠在它上面是重复的(旧的动作钮 Toast 那条路已删)
      this.updTag = latest
      this.updRepo = repo
      this.updCur = cur
      this.updOpen = true
    } else {
      this.showToast(this.L('tb.upToDate').replace('{v}', cur), 'info')
    }
  }

  /** GET 一个发布源, 取 semver 最大 tag; 任何失败返回 ''(下一条通道) */
  private async fetchTag(url: string): Promise<string> {
    const h = http.createHttp()
    try {
      const resp = await h.request(url, {
        method: http.RequestMethod.GET,
        connectTimeout: 8000,
        readTimeout: 10000,
        expectDataType: http.HttpDataType.STRING
      })
      if (resp.responseCode !== 200) {
        return ''
      }
      const body: Object = JSON.parse(resp.result as string) as Object
      return latestTag(body)
    } catch (e) {
      return ''
    } finally {
      h.destroy()
    }
  }

  /** HIG 适配项1:返回手势拦截——弹层开着时返回=关弹层而非退出应用;其余透传系统 */
  onBackPress(): boolean {
    // O3-7: Esc 层栈优先(后开先关): 命令面板 / 快捷键面板 / 菜单 / 引导卡 / 抽屉 / 设置
    if (this.closeTopLayer()) {
      return true
    }
    if (this.guideOpen) {
      this.guideOpen = false
      return true
    }
    if (this.drawerOpen) {
      this.drawerOpen = false
      return true
    }
    if (this.wizardOpen) {
      AppStorage.setOrCreate('wizardOpen', false)
      this.store.markWizardDone()
      return true
    }
    if (this.settingsOpen) {
      this.settingsOpen = false
      return true
    }
    return false
  }

  private L(key: string): string {
    return t(key, this.locale === 'en' ? 'en' : 'zh')
  }

  // ================= v7 O3-7: 命令面板 / 快捷键面板 / 全局快捷键 / Esc 层栈 =================
  /** 当前打开的浮层 id 列表(栈序 = 打开序; Windows 层栈按 open 登记, 此处按声明顺序同步)
   *  顺序即 Esc 关闭优先级: 后面的先关 */
  private syncLayers(): void {
    const want: string[] = []
    if (this.wsMenuOpen) { want.push('wsMenu') }
    if (this.docMenuOpen) { want.push('docMenu') }
    if (this.sideWsOpen) { want.push('sideWs') }
    if (this.modelMenuOpen) { want.push('modelMenu') }
    if (this.moreMenuOpen) { want.push('moreMenu') }
    // FIX-9(Windows ui/Menu.tsx: 每个子菜单独立 useEscapeLayer): 子菜单开着时 Esc 先收子菜单、再关父 ⋯ 菜单
    if (this.moreMenuOpen && this.moreSubId !== '') { want.push('moreSub') }
    // LOC-3J: 输入区「+」菜单也是一层(工具栏菜单之后、settings 之前)→ Esc 经 closeTopLayer 先关它, Ctrl+K 开面板不关它(面板在它上面, 先关面板); 走 closeAllLayers 的是 Ctrl+N / Ctrl+B / Ctrl+I / Ctrl+F
    if (this.composerMenuOpen) { want.push('composerMenu') }
    if (this.settingsOpen) { want.push('settings') }
    // LOC-F3m: 配置模型服务里的「模型」下拉也是一层(在设置层之上;向导不在层栈里, 那时它是唯一的一层)→ Esc 先关它
    if (this.pvMenuOpen) { want.push('pvMenu') }
    if (this.guideOpen) { want.push('guide') }
    if (this.drawerOpen) { want.push('drawer') }
    if (this.shortcutsOpen) { want.push('shortcuts') }
    if (this.sideCtxOpen) { want.push('sideCtx') }
    if (this.cmdkOpen) { want.push('cmdk') }
    // OUPD1(OH-B1): 更新对话框是最上面一层(全窗遮罩盖着一切)→ Esc 先关它
    if (this.updOpen) { want.push('upd') }
    for (let i = this.layers.count() - 1; i >= 0; i--) {
      const id = this.layers.peek(i)
      if (id !== '' && want.indexOf(id) < 0) { this.layers.remove(id) }
    }
    for (let i = 0; i < want.length; i++) { this.layers.push(want[i]) }
  }

  /** 关最上层(Windows closeTopLayer): 返回是否关了东西 */
  private closeTopLayer(): boolean {
    this.syncLayers()
    const id = this.layers.pop()
    if (id === '') { return false }
    this.closeLayer(id)
    return true
  }

  private closeLayer(id: string): void {
    if (id === 'wsMenu') { this.wsMenuOpen = false } 
    else if (id === 'docMenu') { this.docMenuOpen = false }
    else if (id === 'modelMenu') { this.modelMenuOpen = false }
    else if (id === 'moreSub') { this.moreSubId = '' }
    else if (id === 'moreMenu') { this.moreMenuOpen = false; this.moreSubId = '' }
    else if (id === 'settings') { AppStorage.setOrCreate('settingsOpen', false) }
    else if (id === 'guide') { this.guideOpen = false }
    else if (id === 'drawer') { this.drawerOpen = false }
    else if (id === 'shortcuts') { this.shortcutsOpen = false }
    else if (id === 'cmdk') { this.cmdkOpen = false }
    else if (id === 'sideCtx') { this.closeSideCtx() }
    else if (id === 'sideWs') { this.sideWsOpen = false }
    else if (id === 'composerMenu') { this.composerMenuOpen = false }
    else if (id === 'pvMenu') { this.pvMenuOpen = false }
    else if (id === 'upd') { this.updOpen = false }
  }

  /** LOC-F3m: 模型下拉打开的那一刻, ProviderSetup 写进 AppStorage 的位置与条目抄到本页的状态上(渲染用的就是这两个) */
  private onPvMenu(): void {
    const box = AppStorage.get<ModelMenuBox>('pvMenuBox')
    if (box !== undefined) {
      this.pvMenuBox = box
    }
    const items = AppStorage.get<MenuItem[]>('pvMenuItems')
    if (Array.isArray(items)) {
      this.pvMenuItems = items
    }
  }

  private onSideWs(): void {
    const items = AppStorage.get<MenuItem[]>('sideWsItems') ?? []
    if (Array.isArray(items)) { this.sideWsItems = items }
    // 锚 (8, 88) = Sidebar 原 position(相对其根, 根在工具栏下) = Index 根 Stack 坐标; y 钳位由 placeMenuPoint 处理
    this.sideWsPlace = placeMenuPoint(8, 88, 264, menuHeight(this.sideWsItems), this.winW, this.winH + Metrics.toolbarH)
  }

  /** FIX-12(①): 行菜单钳位(Sidebar 发来点击点 x/y + items)—— 面板内容区坐标系(根 Stack = 内容区 1160×696 实测), vp = 本页 winW × winH */
  private onSideCtx(): void {
    const x = AppStorage.get<number>('sideCtxX') ?? 0
    const y = AppStorage.get<number>('sideCtxY') ?? 0
    const items = AppStorage.get<MenuItem[]>('sideCtxItems') ?? []
    if (Array.isArray(items)) { this.sideCtxItems = items }
    this.sideCtxPlace = placeMenuPoint(x, y, 200, menuHeight(this.sideCtxItems), this.winW, this.winH + Metrics.toolbarH)
  }

  private closeSideCtx(): void {
    this.sideCtxOpen = false
  }

  /** 关全部浮层(Windows closeAllLayers: 快捷键切换面板 / 聚焦搜索之前) */
  private closeAllLayers(): void {
    // LOC-F3l:记一下「全局快捷键一并关掉全部浮层」又发生了一次;被这一下关掉的菜单不把焦点还给触发钮 —— 那时要拿焦点的是这个快捷键自己打开的东西(Ctrl+F 的侧栏搜索框)
    AppStorage.setOrCreate('menuKbCloseAll', (AppStorage.get<number>('menuKbCloseAll') ?? 0) + 1)
    this.syncLayers()
    const ids = this.layers.popAll()
    for (let i = 0; i < ids.length; i++) { this.closeLayer(ids[i]) }
    tipHide()
  }

  /** LOC-F3l:命令面板 / 快捷键面板盖在菜单上面的时候通知菜单(菜单里移动 / 选中的键拦住不动;Windows 是焦点进了面板, 效果一样)。
   *  POL5:开 / 关也走对话框的焦点礼仪(见下面三个方法)。 */
  private onPanelsChange(): void {
    AppStorage.setOrCreate('menuKbCovered', this.cmdkOpen || this.shortcutsOpen)
    if (this.cmdkOpen || this.shortcutsOpen) { this.noteDialogOpening() }
    this.restoreFocusAfterDialogs()
  }

  /** POL5:设置层由 AppStorage 开 / 关(工具栏齿轮 / ⋯ 菜单 / 命令面板 / 它自己的关闭钮 / Esc 层栈), 与上面两个面板同一条路 */
  private onSettingsOpenChange(): void {
    if (this.settingsOpen) { this.noteDialogOpening() }
    this.restoreFocusAfterDialogs()
  }

  /** POL5(Windows ui/dialog.ts useDialogFocus:打开时记住出发元素):这一串对话框的第一个打开之前, 哪个输入框拿着焦点就记下
   *  (面板切到设置时那笔记账留着);再让输入区 / 侧栏搜索框退出编辑态把焦点让出来 —— 聚焦中的输入框不会被新节点的 defaultFocus
   *  抢走(取证机 2027-01-01 23:05 实测:Ctrl+K 之后打的字进了面板背后的输入区, Esc 也先被输入框吃掉)。 */
  private noteDialogOpening(): void {
    if (this.focusBack === '') {
      this.focusBack = focusBackTarget(AppStorage.get<boolean>('composerFocused') === true, AppStorage.get<boolean>('sbSearchFocused') === true)
    }
    AppStorage.setOrCreate('inputHandoffRev', (AppStorage.get<number>('inputHandoffRev') ?? 0) + 1)
  }

  /** POL5(useDialogFocus:关闭时把焦点还回去):三个对话框全关了才还;还焦推迟一拍(面板刚拆, 节点下一帧才让得出),
   *  到那一拍又开着别的对话框(命令面板 →「打开设置」)就先不还, 记账留给最后关的那个。 */
  private restoreFocusAfterDialogs(): void {
    if (this.focusBack === '' || this.focusRestorePending) { return }
    if (!dialogsClosed(this.cmdkOpen, this.shortcutsOpen, this.settingsOpen)) { return }
    this.focusRestorePending = true
    const target = this.focusBack
    setTimeout((): void => {
      this.focusRestorePending = false
      if (target !== this.focusBack || !dialogsClosed(this.cmdkOpen, this.shortcutsOpen, this.settingsOpen)) { return }
      this.focusBack = ''
      const id = focusBackId(target)
      if (id === '') { return }
      try { focusControl.requestFocus(id) } catch (e) { /* 忽略 */ }
    }, 30)
  }

  private anyModal(): boolean {
    return this.settingsOpen || this.cmdkOpen || this.shortcutsOpen || this.wizardOpen
  }

  /** 打开命令面板(Windows openCmdk L634-638: 关设置 / 关快捷键) */
  private openCmdk(): void {
    AppStorage.setOrCreate('settingsOpen', false)
    this.shortcutsOpen = false
    this.cmdkOpen = true
  }

  /** 打开快捷键面板(Windows openShortcuts L629-633) */
  private openShortcuts(): void {
    this.cmdkOpen = false
    AppStorage.setOrCreate('settingsOpen', false)
    this.shortcutsOpen = true
  }

  /** POL1b(Windows panels.css .settings-panel: height auto + max-height calc(100vh - 64px)):面板高度 = 页头 + 内容实高
   *  (SettingsPage 经 AppStorage 报来),封顶窗口高 − 64;内容还没量到(刚打开的头一帧)先用封顶值,量到后立刻收回来。
   *  历史:O3-8 / FIX-31 曾是 min(720, round((winH + 工具栏 52) × 0.9)) —— vh 是整个窗口高, winH 只是三栏区实高。 */
  private sheetH(): number {
    const max = Math.round(this.winH + Metrics.toolbarH - 64)
    if (this.sheetInnerH > 0) {
      return Math.min(max, this.sheetInnerH)
    }
    return max
  }

  /** FIX-31: 面板顶部 y = 以整个窗口高(工具栏 + 三栏区)居中 → 1160×696 时 35。
   *  实测(2026-12-06): 三栏区 Stack 的原点就是窗口顶(工具栏是 Stack 内兄弟节点), 不能再减工具栏(减了会到 -17)。 */
  private sheetY(): number {
    const full = this.winH + Metrics.toolbarH
    return Math.round((full - this.sheetH()) / 2)
  }

  /** LOC-F3q(Windows NARROW1): 面板宽 = min(600, 窗口宽 − 32) —— 窗口宽不到 632 时两侧各留 16, 不再被窗口边裁掉。
   *  取证机实测(2026-12-18, 改前): 面板写死 600, 窗口 565 宽时左右各被裁掉约 20px。 */
  private settingsW(): number {
    return Math.min(600, this.winW - 32)
  }

  /** 打开设置(不指定页签) */
  private openSettingsLayer(): void {
    AppStorage.setOrCreate('settingsTab', '')
    AppStorage.setOrCreate('settingsOpen', true)
  }

  /** 侧栏开关(Windows toggleSidebar: 窄窗 = 抽屉开合, 宽窗 = 收展) */
  private toggleSidebarLayer(): void {
    if (this.isNarrow()) { this.drawerOpen = !this.drawerOpen; return }
    this.sidebarOpen = !this.sidebarOpen
  }

  /** 新建会话(Windows App.tsx L546-556 newSession, FIX-7 对齐):
   *  id = 本地占位 'web-<now36>'; 设为当前会话(→ 侧栏顶部出现并选中「新会话」行 / 检查器「当前会话」显示该 id / 工具栏标题);
   *  清中栏消息与流式(startSse(id) → newChatState); 窄窗抽屉收起。
   *  首次发送时 WP 原样带该 id POST /api/task(Windows send L843 同; runtime 对未知 sid 即建新会话);
   *  服务端列表刷新(整表替换)后本地占位行自然消失(Windows refreshSessions(null) 同)。
   *  不再发 sbKeyReq 'new'(非空 activeId 经 @Link 正常触发 Sidebar.onActiveChanged → publishTitle)。 */
  private newSessionLayer(): void {
    // POL1d:id 的生成、开流、发信号都在 store.openLocalSession(空状态下直接发送走的是同一个函数、同一个 id)
    this.activeId = this.store.openLocalSession()
    if (this.drawerOpen) {
      this.drawerOpen = false
    }
    // openSession 信号已由 openLocalSession 发过(onSessionOpened 与上面的赋值是同一个 id), 这里不再发第二遍
  }

  /** 检查器开合 + 切页签(命令面板 tab:<id>; Windows setDockOpen(true) + setDockTab) */
  private openDockTab(tabId: string): void {
    AppStorage.setOrCreate('dockOpen', true)
    AppStorage.setOrCreate('dockTabReq', tabId)
    AppStorage.setOrCreate('dockTabRev', (AppStorage.get<number>('dockTabRev') ?? 0) + 1)
  }

  /** 命令面板执行(Windows commands[].run; id 与 App.tsx L945-953 一致) */
  private runCommand(id: string): void {
    if (id === 'new-session') { this.newSessionLayer() }
    else if (id === 'stop') { AppStorage.setOrCreate('wpReq', 'stop'); AppStorage.setOrCreate('wpRev', (AppStorage.get<number>('wpRev') ?? 0) + 1) }
    else if (id === 'toggle-sidebar') { this.toggleSidebarLayer() }
    else if (id === 'toggle-inspector') { AppStorage.setOrCreate('dockOpen', !(AppStorage.get<boolean>('dockOpen') ?? true)) }
    else if (id === 'open-settings') { this.openSettingsLayer() }
    else if (id === 'open-shortcuts') { this.openShortcuts() }
    else if (id.startsWith('tab:')) { this.openDockTab(id.slice(4)) }
  }

  /** O3-7: 修饰键本地按下状态(左/右 Ctrl·Alt·Shift 的 Down/Up 都经根容器; 与 getModifierKeyState 取 OR) */
  private ctrlHeld: boolean = false
  private altHeld: boolean = false
  private shiftHeld: boolean = false

  private trackModifier(code: number, type: KeyType): void {
    const down = type === KeyType.Down
    if (code === KEY.CTRL_LEFT || code === KEY.CTRL_RIGHT) { this.ctrlHeld = down }
    else if (code === KEY.ALT_LEFT || code === KEY.ALT_RIGHT) { this.altHeld = down }
    else if (code === KEY.SHIFT_LEFT || code === KEY.SHIFT_RIGHT) { this.shiftHeld = down }
  }

  /** 全局快捷键(Windows App.tsx L707-738 onKey; 根容器获焦 + 子节点冒泡)
   *  Esc: 先关最上层; 无浮层且焦点在侧栏搜索框 → 清空(已空 → 失焦)
   *  Ctrl 组合: k/, 自身切换(modal 时仍可关); n/b/f/alt+i modal 时忽略, 否则 closeAllLayers 后执行 */
  private onRootKey(e: KeyEvent): boolean {
    const code = e.keyCode
    // 修饰键 Up/Down 都要跟踪(在 Down 早退之前): 本地状态是主判据
    this.trackModifier(code, e.type)
    if (e.type !== KeyType.Down) { return false }
    if (code === KEY.ESC) {
      if (this.closeTopLayer()) { return true }
      if (this.sbSearchFocused) {
        this.sbKeyReq = 'esc'; this.sbKeyRev++
        return true
      }
      return false
    }
    // 修饰键: 本地跟踪 Down/Up 为主(设备 uinput 注入的普通键不带修饰键位图, getModifierKeyState 在 K 事件时读 false),
    // 平台位图为辅(文档写法 'Ctrl' | 'Alt' | 'Shift'; since 12)。两者取 OR: 真键盘两位皆真, 注入只有本地为真。
    let ctrl = this.ctrlHeld
    let alt = this.altHeld
    let shift = this.shiftHeld
    try {
      if (e.getModifierKeyState !== undefined) {
        ctrl = ctrl || e.getModifierKeyState(['Ctrl'])
        alt = alt || e.getModifierKeyState(['Alt'])
        shift = shift || e.getModifierKeyState(['Shift'])
      }
    } catch (err) {
      // 401 参数错等: 以本地跟踪为准
    }
    if (!ctrl) { return false }
    const h: Hotkey = resolveHotkey(code, ctrl, alt, shift)
    if (h === 'none') { return false }
    const modal = this.anyModal()
    if (h === 'palette') { if (this.cmdkOpen) { this.cmdkOpen = false } else { this.openCmdk() }; return true }
    if (h === 'shortcuts') { if (this.shortcutsOpen) { this.shortcutsOpen = false } else { this.openShortcuts() }; return true }
    // O3-8(Windows Ctrl+, 自身切换): 设置开着时 Ctrl+, = 关(须在 modal 拦截之前)
    if (h === 'settings' && this.settingsOpen) { AppStorage.setOrCreate('settingsOpen', false); return true }
    if (modal) { return true }
    this.closeAllLayers()
    if (h === 'settings') { this.openSettingsLayer() }
    else if (h === 'new') { this.newSessionLayer() }
    else if (h === 'sidebar') { this.toggleSidebarLayer() }
    else if (h === 'inspector') { AppStorage.setOrCreate('dockOpen', !(AppStorage.get<boolean>('dockOpen') ?? true)) }
    else if (h === 'search') {
      // Windows L731-736: 侧栏不可见先显示, 再 focus + select
      if (!this.sidebarOpen && this.isNarrow()) { this.drawerOpen = true } 
      else if (!this.sidebarOpen) { this.sidebarOpen = true }
      this.sbKeyReq = 'focus'; this.sbKeyRev++
    }
    return true
  }

  /** POL5b:Composer 拦下的 Ctrl+/ / Ctrl+,(输入区聚焦时这两个组合不走 onKeyEvent,见 model/FocusHandoff.ets chordInsertHotkey)。
   *  开关规则与 onRootKey 里那两行一字不差:快捷键面板自身切换;设置开着时 Ctrl+, = 关(须在 modal 拦截之前),别的浮层开着时忽略,
   *  否则关掉全部浮层再开设置。 */
  private onInsertHotkey(): void {
    const h: string = AppStorage.get<string>('insertHotkey') ?? ''
    if (h === 'shortcuts') { if (this.shortcutsOpen) { this.shortcutsOpen = false } else { this.openShortcuts() }; return }
    if (h !== 'settings') { return }
    if (this.settingsOpen) { AppStorage.setOrCreate('settingsOpen', false); return }
    if (this.anyModal()) { return }
    this.closeAllLayers()
    this.openSettingsLayer()
  }

  build() {
    Stack({ alignContent: Alignment.TopStart }) {
    Column({ space: 0 }) {
      // v6.1: 本地共享横幅(仅 local-share 且当前连的就是本机)
      if (this.showBanner) {
        Row({ space: 8 }) {
          LucideIcon({ name: 'keyboard', side: 16, color: this.tc(Th.c.brand) })   // LOC-F3h:尺寸只取 Windows 有的那几种(这条横幅本身 Windows 没有, 记给对照表)
          Text(this.L('banner.localKernel'))
            .fontSize(11)
            .fontColor(this.tc(Th.c.text2))
            .layoutWeight(1)
          Row() { LucideIcon({ name: 'x', side: 16, color: this.tc(Th.c.text3) }) }
            .padding({ left: 8, right: 8 })
            .onClick(() => { this.showBanner = false })
        }
        .width('100%')
        .height(26)
        .padding({ left: 12, right: 12 })
        .linearGradient(Th.solid(this.tc(Th.c.brandBg)))
        .alignItems(VerticalAlign.Center)
      }

      // ---- v7 统一工具栏(蓝本 §5.8: 52 全宽玻璃, 贯穿侧栏与检查器上方) ----
      Toolbar()   // O3-2: 数据经 AppStorage 订阅(@StorageProp 禁止调用处初始化), 无入参

      // ---- 三栏(v7 O3-1, 对照表 A5/A6/A8/A9/A11; Windows 基准 app.css L144 / L297-314) ----
      //   >1100: [侧栏 264 | 中栏 | 检查器 360]      (A5 恒 264 / A6 恒 360, 删 200 / 300 档)
      //   ≤1100: [侧栏 220 | 中栏] + 检查器横贯下方 max-height 40vh   (A8; Windows grid-column 1/-1, 侧栏 220)
      //   ≤820 : 侧栏退出本行, 改 Stack 顶层覆盖式抽屉(见下方 drawer 层)   (A9)
      //   dockOpen=false 时检查器不渲染 → 工具栏开关真正开合(A11, 同 Windows `{dockOpen && <Inspector>}`)
      Column({ space: 0 }) {
        Row({ space: 0 }) {
          if (this.sidebarOpen && !this.isNarrow()) {
            Sidebar({ activeId: this.activeId, keyReq: this.sbKeyReq, keyRev: this.sbKeyRev }).width(this.dockAtBottom() ? 220 : Metrics.sidebarW).flexShrink(0)
          }
          WorkspacePane({ activeId: this.activeId })
            .layoutWeight(1)
            .constraintSize({ minWidth: 0 })
            .height('100%')
            .flexShrink(0)
          if (this.dockOpen && !this.dockAtBottom()) {
            DockPane({ panelW: Metrics.dockW, winW: this.winW, winH: this.winH }).width(Metrics.dockW).flexShrink(0)   // FIX-38: 视口传给 FilesPane 菜单钳位
          }
        }
        .width('100%')
        .layoutWeight(1)
        .constraintSize({ minHeight: 0 })
        .alignItems(VerticalAlign.Top)
        if (this.dockOpen && this.dockAtBottom()) {
          // A8: 检查器移到下方, 横贯侧栏+中栏, 高 40vh, 顶部 0.5 分隔线(Windows .dock max-height 40vh; border-top)
          DockPane({ panelW: this.winW, winW: this.winW, winH: this.winH })   // FIX-38: 视口高传给 FilesPane 钳位
            .width('100%')
            .height(Math.floor((this.winH + Metrics.toolbarH) * 0.4))
            .flexShrink(0)
            .border({ width: { top: 0.5 }, color: this.tc(Th.c.separator) })
        }
      }
      .layoutWeight(1)
      .width('100%')
      .onAreaChange((_o: Area, n: Area) => {
        // A8/A9: 三栏区宽 → 断点; 高 → 40vh; 离开窄窗自动收抽屉(Windows mq change → setDrawerOpen(false))
        const w = n.width
        const hh = n.height
        const hv = typeof hh === 'number' ? hh : parseInt(hh.toString(), 10)
        if (!Number.isNaN(hv) && hv > 0) {
          this.winH = hv
        }
        const v = typeof w === 'number' ? w : parseInt(w.toString(), 10)
        if (!Number.isNaN(v) && v > 0) {
          this.winW = v
          AppStorage.setOrCreate('winW', v)   // LOC-F3t:发布给工具栏(它只认这一份;它自己根节点的 onAreaChange 在本系统上永远慢一拍)。与下面 inspMerged() 用的是同一个值
          if (v > 820 && this.drawerOpen) {
            this.drawerOpen = false
          }
          this.publishSbVis()   // FIX-6: 窄窗断点变化 → 侧栏钮 tooltip 文案切换
          WinEnv.contentResized()   // LOC-F3t:内容区尺寸变了 → EntryAbility(本系统 windowRectChange 回 801, 窗口级的信号收不到)
        }
      })

      // ---- v7 O3-8 设置面板(Windows panels.css settings-panel: 轻遮罩 + 600 × min(720, 90vh) 圆角 14 bgGrouped shadow-lg; 居中; 禁 .overlay) ----
      if (this.settingsOpen) {
        // 轻遮罩(点按关闭)
        // 遮罩用 Rectangle 显式绘制(空 Column 在 Stack 内可能被 0 尺寸布局)
        Rect()
          .width(this.winW + 240)
          .height(800)
          .fill(this.tc(Th.c.bgScrim))   // O2-e: 蓝本 §2.2 遮罩(浅 18% / 深 40%)
          .position({ x: -240, y: 0 })
          .hitTestBehavior(HitTestMode.Default)
          // O2-g: 遮罩/面板各自挂主题依赖(根节点的 themeRev 挂钩不会传给 if 分支内子节点)
          .opacity(this.themeRev >= 0 ? 1 : 1)
          .onClick(() => { AppStorage.setOrCreate('settingsOpen', false) })
          .zIndex(90)
        // 面板(Windows panels.css settings-panel: 600 × min(720, 90vh) 圆角 14 bgGrouped shadow-lg; 居中; 页头 6 图标页签 + X 由 SettingsPage 自绘)
        Column({ space: 0 }) {
          SettingsPage()
        }
        .width(this.settingsW())
        .height(this.sheetH())
        .backgroundColor(this.tc(Th.c.bgGrouped))
        .borderRadius(Metrics.radiusSheet)
        .shadow({ radius: 68, color: Th.isDark ? '#59000000' : '#30000000', offsetY: 28 })
        .clip(true)
        .position({ x: (this.winW - this.settingsW()) / 2, y: this.sheetY() })
        .zIndex(100)
        .opacity(this.themeRev >= 0 ? 1 : 1)
        .transition(TransitionEffect.OPACITY.combine(TransitionEffect.translate({ y: 16 }))
          .animation({ duration: Th.dur(Motion.sheet), curve: Motion.easeOut }))
      }
      // ---- v7 O3-1 A9: ≤820 侧栏覆盖式抽屉(Windows app.css L301-313: fixed top 52 / 280px / max 82vw / translateX 320ms ease-in-out / scrim 点击关) ----
      if (this.isNarrow() && this.drawerOpen) {
        // 遮罩(工具栏之下, 全宽到底; 点击关闭)
        Rect()
          .width(this.winW)
          .height(this.winH)
          .fill(this.tc(Th.c.bgScrim))
          .position({ x: 0, y: Metrics.toolbarH })
          .hitTestBehavior(HitTestMode.Default)
          .opacity(this.themeRev >= 0 ? 1 : 1)
          .onClick(() => { this.drawerOpen = false })
          .zIndex(72)
        // 抽屉本体: 从左滑入(-100% → 0), 320ms ease-in-out; 大阴影 + 玻璃底
        Sidebar({ activeId: this.activeId, drawerW: this.drawerW(), keyReq: this.sbKeyReq, keyRev: this.sbKeyRev })
          .width(this.drawerW())
          .height(this.winH)
          .position({ x: 0, y: Metrics.toolbarH })
          .shadow({ radius: 28, color: Th.isDark ? '#80000000' : '#40000000', offsetX: 4 })
          .zIndex(73)
          .opacity(this.themeRev >= 0 ? 1 : 1)
          .transition(TransitionEffect.translate({ x: -this.drawerW() })
            .animation({ duration: Th.dur(Motion.slow), curve: Curve.EaseInOut }))
      }
      if (this.wizardOpen) {
        Wizard()
          .position({ x: 0, y: 0 })
          .zIndex(100)
      }
    }
    .width('100%')
    .height('100%')
    .backgroundColor(this.tc(Th.c.bg))
    .id('p-root')   // O3-13 parity: 内容区根(结构导出原点; Windows #app)
    .opacity(this.themeRev >= 0 ? 1 : 1)   // O2-e: 主题依赖(themeRev 变 → 重绘 Th.c.*)

    // ---- v7 自绘菜单(条件子节点 = 关闭即卸载; 蓝本 §5.6); 任一打开时透明遮罩吃外部点击 → 关闭 ----
    if (this.anyMenuOpen()) {
      Rect()
        .width(this.winW)
        .height(this.winH + Metrics.toolbarH)
        .fill(Color.Transparent)
        .position({ x: 0, y: 0 })
        .hitTestBehavior(HitTestMode.Default)
        .zIndex(150)
        .onClick(() => { this.closeMenus() })
    }
    // B2 ▾ 工作区菜单(Windows wsEntries: 「选择工作区」头 + 每工作区一项(folder / 当前 folder-open ✓ meta=path; 选中 = 在该工作区新建会话) + sep + 「添加工作区…」; minWidth 264)
    if (this.wsMenuOpen) {
      AppMenu({
        items: this.wsItemsForMenu(),
        signalKey: 'menuReq',
        menuW: 264,
        originX: 144,
        winW: this.winW,
        maxH: this.menuRoomH(Metrics.toolbarH - 2),   // POL4: 工作区多了菜单里能滚
        focusId: 'mk-ws', returnFocusId: 'tip-ws', onClose: () => { this.closeMenus() }   // LOC-F3l:键盘导航;关掉后焦点回到 ▾ 钮
      })
        .position({ x: 144, y: Metrics.toolbarH - 2 })   // O3-17: Windows ws 菜单 left = ▾ 钮左缘 144(首项 x 149)
        .zIndex(200)
        .id('p-menu-workspace')   // O3-13 parity: 工具栏「选择工作区」菜单(Windows title-menu → ws)
    }
    // B4 文档菜单(Windows docEntries: 重命名… pencil / 导出 Markdown download / sep / 归档 archive)
    if (this.docMenuOpen) {
      AppMenu({
        items: this.docItems(),
        signalKey: 'menuReq',
        menuW: 200,
        originX: this.docMenuX,
        winW: this.winW,
        maxH: this.menuRoomH(42),
        focusId: 'mk-doc', returnFocusId: 'tip-doc', onClose: () => { this.closeMenus() }   // LOC-F3l:键盘导航;关掉后焦点回到文档菜单钮
      })
        // Windows placeFloating: top = 钮底(16+20) + offset 6 = 42(doc 钮 20 高, 非 36 高的图标钮)
        .position({ x: this.docMenuX, y: 42 })
        .zIndex(200)
        .id('p-menu-title')   // O3-13 parity: 工具栏「会话操作」菜单(Windows doc-menu-btn → doc-menu)
    }
    // FIX-12(①): 侧栏会话行右键/长按菜单 —— 与 ⋯ 菜单同层(zIndex 200, 在中栏之上), 位置按窗口钳位(右放不下往左 / 下放不下往上;
    //   Windows Menu.tsx createPortal + position.ts placeFloating)。此前渲染在 Sidebar 内部 position(点击点) → 行右半边菜单伸出侧栏被中栏盖住。
    if (this.sideCtxOpen) {
      AppMenu({ items: this.sideCtxItems, signalKey: 'ctxMenuReq', menuW: 200, focusId: 'mk-ctx', onClose: () => { this.closeMenus() } })   // LOC-F3l:键盘导航
        .accessibilityGroup(true)
        .position({ x: this.sideCtxPlace.left, y: this.sideCtxPlace.top })
        .zIndex(200)
        .id('p-menu-session')   // O3-13 parity: 会话行菜单(Windows session context menu)
    }
    // FIX-12(①): 侧栏工作区菜单(同款裁切: 右缘 370 > 侧栏 264 被中栏盖住)—— 铺到中栏之上, 锚点 (8, 88) 不变
    if (this.sideWsOpen) {
      AppMenu({ items: this.sideWsItems, signalKey: 'wsSideReq', menuW: 264, maxH: this.sideWsPlace.maxH, focusId: 'mk-side-ws', onClose: () => { this.closeMenus() } })   // LOC-F3l:键盘导航;POL4:可用高度来自定位结果
        .position({ x: this.sideWsPlace.left, y: this.sideWsPlace.top })
        .zIndex(200)
        .id('p-menu-workspace')   // O3-13 parity: 侧栏工作区行菜单(与工具栏 ws 菜单同一区域 id, 同一时刻只开一个)
    }
    // B11 模型菜单(min 260 右对齐; 每 provider 一项 = 模型名, 当前 ✓, meta = provider 名; 无 外观/About)
    if (this.modelMenuOpen) {
      AppMenu({
        items: this.modelItems(),
        signalKey: 'menuReq',
        menuW: 260,
        originX: this.winW - 420,
        winW: this.winW,
        maxH: this.menuRoomH(46),
        focusId: 'mk-model', returnFocusId: 'tip-model', onClose: () => { this.closeMenus() }   // LOC-F3l:键盘导航;关掉后焦点回到模型钮
      })
        // O3-17: Windows 模型钮 [x,12,w,28] 底 40 + offset 6 = 46(首项 51); 非 36 高图标钮
        .position({ x: this.winW - 420, y: 46 })
        .zIndex(200)
        .id('p-menu-model')   // O3-13 parity: 工具栏模型菜单
    }
    // LOC-3J: 输入区「+」菜单 —— 照 FIX-12(②) 侧栏会话行菜单的先例挪到本页根层(与其它菜单同层 zIndex 200, 在透明遮罩之上)。
    //   此前画在 Composer 输入卡内部的 Stack 里(.position({x:11,y:-53}).zIndex(200) 只在输入区内部比层级):
    //   本页透明遮罩(150)和其它菜单都盖在它上面, 且 anyMenuOpen / syncLayers / closeLayer / closeMenus 里都没有它 →
    //   点外面不关、Esc 不关、与 ▾ 菜单 / 命令面板同屏。位置由 Composer 点「+」时经 TipAnchor.byId('tip-composer-add') 写入
    //   (x = 钮左, y = 钮顶 - 6 - 76); 外观原样搬进 ComposerMenu(宽 200 / pad 5 / 行高 22 / 图标 14), 三项 bounds 不变。
    if (this.composerMenuOpen) {
      ComposerMenu({
        locale: this.locale,
        keyboard: true, returnFocusId: 'tip-composer-add',   // LOC-F3l:键盘导航;关掉后焦点回到「+」钮
        onClose: () => { this.composerMenuOpen = false },
        onPick: (id: string) => {
          // 先关再执行(与原 Composer.menuRow.onClick 顺序一致): 计数保证同项连选也触发 @Watch
          this.composerMenuOpen = false
          AppStorage.setOrCreate('composerMenuPick', id)
          AppStorage.setOrCreate('composerMenuRev', (AppStorage.get<number>('composerMenuRev') ?? 0) + 1)
        }
      })
        .position({ x: this.composerMenuX, y: this.composerMenuY })
        .zIndex(200)
    }
    // LOC-F3m: 配置模型服务里的「模型」下拉 —— 画在根层(表单在设置页的滚动区 / 向导的卡片里, 画在自己身上会被裁);位置由 ProviderSetup 写入
    if (this.pvMenuOpen) {
      ProviderModelMenu({ items: this.pvMenuItems, box: this.pvMenuBox, onClose: () => { this.closeMenus() } })
        .position({ x: this.pvMenuBox.left, y: this.pvMenuBox.top })
        .zIndex(200)
    }
    // B13 ⋯ 菜单(顺序/文案严格同 Windows moreEntries)
    if (this.moreMenuOpen) {
      AppMenu({
        items: this.moreItems(),
        signalKey: 'menuReq',
        menuW: 200,   // FIX-6: Windows ⋯ 菜单无 minWidth → ui.css min-width 200; 右缘 winW-22 不变
        originX: this.winW - 222,
        winW: this.winW,
        maxH: this.menuRoomH(Metrics.toolbarH - 2),
        subHostKey: 'moreSub',   // FIX-8(④): 子菜单由本页渲染(翻左 = 负偏移, Stack 内被裁)
        focusId: 'mk-more', returnFocusId: 'tip-more', onClose: () => { this.closeMenus() }   // LOC-F3l:键盘导航;关掉后焦点回到 ⋯ 钮
      })
        .position({ x: this.winW - 222, y: Metrics.toolbarH - 2 })
        .zIndex(200)
        .id('p-menu-more')   // O3-13 parity: 工具栏「更多」菜单(Windows more-menu)
      // FIX-8(④): ⋯ 菜单的二级子菜单(语言 ▸)。Windows Menu.tsx L229-240 side=right + flip → 右侧放不下翻到左侧,
      //   子菜单右缘 = 父菜单左缘 - 6(父菜单右缘 winW-22, 右侧仅 22 放不下 200 宽 → 恒翻左); 与父菜单同层 zIndex 200。
      //   AppMenu 自身是子菜单时 subHostKey='' → 其内部不再嵌套发布; 宿主渲染时同传 subHostKey 让它继续发布(本页只有一层子菜单, 传空即可)。
      if (this.moreSubId !== '') {
        // LOC-F3l:「语言 ▸」子菜单认键盘 —— ← 关自己;→ / Enter 展开的子菜单一开始高亮第一项并拿焦点;关掉后焦点与光标回到「语言」那一行
        AppMenu({ items: this.moreSubItems(), signalKey: 'menuReq', menuW: 200, originX: this.winW - 428, winW: this.winW,
          focusId: 'mk-more-sub', returnFocusId: 'mk-more', ownerId: this.moreSubId, startAtFirst: this.moreSubKb,   // FIX-8:子菜单由本页渲染;LOC-F3l:认键盘
          onClose: () => { this.moreSubId = '' } })
          .position({ x: this.winW - 428, y: Metrics.toolbarH + 4 + this.moreSubY - Metrics.menuPad })
          .zIndex(200)
      }
    }
    // ---- v7 O3-6 F7 连接引导卡(Windows App.tsx L1079-1090 + app.css L326-334): 全屏 scrim-strong 居中; 卡宽 520 圆角 14 bg-elevated
    //      padding 22 24 shadow-lg; 标题 title2 17 semibold; 正文 body label2 lh 1.6; 动作行右对齐 gap 8: primary「选择…」/ ghost「先用演示模式」 ----
    if (this.guideOpen) {
      Rect()
        .width(this.winW + 240)
        .height(this.winH + Metrics.toolbarH)
        .fill(this.tc(Th.c.bgScrimStrong))
        .position({ x: -240, y: 0 })
        .hitTestBehavior(HitTestMode.Default)
        .opacity(this.themeRev >= 0 ? 1 : 1)
        .zIndex(90)
      Column({ space: 0 }) {
        Text(this.L('guide.title'))
          .fontSize(Metrics.fontTitle2)
          .fontWeight(600)
          .fontColor(this.tc(Th.c.label))
          .margin({ bottom: 8 })
        Text(this.L('guide.text'))
          .fontSize(Metrics.fontBody)
          .fontColor(this.tc(Th.c.label2))
          .lineHeight(21)
          .width('100%')
          .margin({ bottom: 14 })
        Row({ space: 8 }) {
          // primary(.btn.primary: accent 底 白字 高 28 圆角 8)
          Text(this.L('guide.pick'))
            .fontSize(Metrics.fontCallout)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.tc(Th.c.onAccent))
            .height(Metrics.btnH)
            .padding({ left: 14, right: 14 })
            .borderRadius(Metrics.btnRadius)
            .linearGradient(Th.solid(this.tc(Th.c.accent)))
            .onClick(() => {
              // Windows pickRuntime → 文件/运行时选择; 本平台等价 = 打开向导(O3-9 向导内选择运行时)
              this.guideOpen = false
              AppStorage.setOrCreate('wizardOpen', true)
            })
          // ghost(.btn.ghost: 透明底 label 字)
          Text(this.L('guide.dismiss'))
            .fontSize(Metrics.fontCallout)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.tc(Th.c.label))
            .height(Metrics.btnH)
            .padding({ left: 14, right: 14 })
            .borderRadius(Metrics.btnRadius)
            .onClick(() => { this.guideOpen = false })
        }
        .width('100%')
        .justifyContent(FlexAlign.End)
        // POL1a(Windows app.css .runtime-guide-details):动作行下面一行「详情」(callout、强调色文字、靠左、无标记), 默认收起;
        //   点开才看得到「自动识别连的是哪里 / 手动指定去哪里填」(callout 12、行高 1.5、次要文字色)。展开时卡向下长, 按钮不挪
        Text(this.L('guide.details'))
          .fontSize(Metrics.fontCallout)
          .fontColor(this.tc(Th.c.accentText))
          .width('100%')
          .margin({ top: 12 })
          .opacity(this.themeRev >= 0 ? 1 : 1)
          .focusable(true)
          .onClick(() => { this.guideDetailOpen = !this.guideDetailOpen })
        if (this.guideDetailOpen) {
          Text(this.L('guide.detailsText'))
            .fontSize(Metrics.fontCallout)
            .lineHeight(Math.round(Metrics.fontCallout * 1.5))
            .fontColor(this.tc(Th.c.label2))
            .width('100%')
            .margin({ top: 4 })
            .opacity(this.themeRev >= 0 ? 1 : 1)
        }
      }
      .width(520)
      .padding({ top: 22, left: 24, bottom: 22, right: 24 })
      .backgroundColor(this.tc(Th.c.bgElevated))
      .borderRadius(Metrics.radiusSheet)
      .shadow({ radius: 32, color: '#2e000000', offsetY: 12 })
      .position({ x: (this.winW - 520) / 2, y: (this.winH - 220) / 2 })
      .zIndex(91)
      .transition(TransitionEffect.OPACITY.animation({ duration: Th.dur(Motion.base), curve: Motion.ease }))
    }
    // ---- OUPD1(OH-B1 A4): 有新版 → 「复制一行安装命令」对话框(整窗遮罩 + 居中卡, components/UpdateDialog.ets);
    //      层级: 引导卡 / 设置 / 向导 / 菜单(≤ 200)之上, Toast(220)/ Tooltip(230)之下 ----
    if (this.updOpen) {
      UpdateDialog({
        tag: this.updTag, current: this.updCur, repo: this.updRepo, locale: this.locale, winW: this.winW,
        busy: this.updBusy,
        onDownload: (): void => { this.onUpdDownload() },
        onCopy: (): void => { this.onUpdCopy() },
        onOpenTerminal: (): void => { this.onUpdOpenTerminal() },
        onOpenRelease: (): void => { this.onUpdOpenRelease() },
        onLater: (): void => { this.updOpen = false }
      })
        .zIndex(215)
    }
    // ---- v7 O3-7 F4 命令面板(Ctrl+K)/ F5 快捷键面板(Ctrl+/)(Windows CommandPalette.tsx; z100) ----
    if (this.cmdkOpen) {
      CommandPalette({ open: this.cmdkOpen, locale: this.locale, winW: this.winW, winH: this.winH,
        onRun: (id: string): void => { this.runCommand(id) },
        onClose: (): void => { this.cmdkOpen = false } })
      .zIndex(240)
    }
    if (this.shortcutsOpen) {
      ShortcutsPanel({ open: this.shortcutsOpen, locale: this.locale, winW: this.winW, winH: this.winH,
        onClose: (): void => { this.shortcutsOpen = false } })
      .zIndex(240)
    }
    // ---- v7 O3-6 F3 Toast 栈: 顶部居中, 工具栏下 8(Windows .toast-stack top calc(toolbar-h + 8px)) ----
    ToastStack()
      .position({ x: 0, y: Metrics.toolbarH + 8 })
      .width(this.winW)
      .zIndex(220)
    // ---- v7 O3-6 F2 Tooltip 单例(Windows TooltipHost portal to body, z 130) ----
    TipHost()
      .zIndex(230)
    }
    // O3-7: 根容器获焦以接收全局快捷键(Windows window keydown); 子节点事件冒泡至此
    .id('root')
    .width('100%')
    .height('100%')
    .focusable(true)
    .defaultFocus(true)
    .onKeyEvent((e: KeyEvent): boolean => { return this.onRootKey(e) })
    .onTouch((e: TouchEvent): void => { this.rootTouch(e) })   // LOC-F3w2:根上每一次按下都记下来(行内重命名框靠它知道点到了别处)
    .onMouse((e: MouseEvent): void => { this.rootMouse(e) })
  }

  /** LOC-F3w2:根节点上每一次按下(触摸 Down / 鼠标左键按下)的窗口坐标与序号, 发到 AppStorage(model/RootDown.ets)。
   *  这个平台上触摸别处 TextInput 不会失焦(取证机实测), 行内重命名框靠这个知道「点到了别处」(components/SessionRowItem.ets 的 onRootDown);
   *  工具栏的按钮区自己拦下触摸, 那里由 components/Toolbar.ets 的 btnTouch 报 */
  private rootTouch(e: TouchEvent): void {
    if (e.type !== TouchType.Down || e.touches.length === 0) { return }
    noteRootDown(e.touches[0].windowX, e.touches[0].windowY)
  }

  /** LOC-F3w2:同上, 鼠标左键按下 */
  private rootMouse(e: MouseEvent): void {
    if (e.button !== MouseButton.Left || e.action !== MouseAction.Press) { return }
    noteRootDown(e.windowX, e.windowY)
  }

  private anyMenuOpen(): boolean {
    return this.modelMenuOpen || this.moreMenuOpen || this.wsMenuOpen || this.docMenuOpen || this.sideCtxOpen || this.sideWsOpen || this.composerMenuOpen || this.pvMenuOpen
  }

  private closeMenus(): void {
    this.modelMenuOpen = false
    this.moreMenuOpen = false
    this.moreSubId = ''
    this.wsMenuOpen = false
    this.docMenuOpen = false
    this.closeSideCtx()
    this.sideWsOpen = false
    this.composerMenuOpen = false
    this.pvMenuOpen = false
  }

  private mk(id: string, label: string): MenuItem {
    const m = new MenuItem()
    m.id = id; m.label = label
    return m
  }

  private sep(id: string): MenuItem {
    const m = new MenuItem()
    m.id = id; m.separatorAbove = true; m.disabled = true
    return m
  }

  /** B11 模型菜单(Windows Toolbar.tsx L135-139): label = pr.model, checked = pr.name === chatProvider, meta = name + hasKey */
  private modelItems(): MenuItem[] {
    const st = this.store.serverState
    const cur = st !== null ? st.model : ''
    const chatP = st !== null ? st.chatProvider : ''
    const list: MenuItem[] = []
    const arr = st !== null ? modelMenuSource(st.providers, st.providersDetail) : []   // B11: 带密钥状态的明细优先(Windows App.tsx L480)
    for (let i = 0; i < arr.length; i++) {
      const p = arr[i] as Record<string, Object>
      const n = p['name']
      const mo = p['model']
      const name = typeof n === 'string' ? n as string : ''
      const model = typeof mo === 'string' ? mo as string : ''
      if (name === '') {
        continue
      }
      const m = this.mk('model:' + name, model !== '' ? model : name)   // Windows L136 label: pr.model
      m.checked = name === chatP                                      // Windows L137 checked: pr.name === p.chatProvider
      m.meta = providerMeta(name, providerHasKey(p))
      list.push(m)
    }
    if (list.length === 0) {
      const m = this.mk('none', this.L('set.noProvider'))
      m.disabled = true
      list.push(m)
    }
    return list
  }

  /** LOC-F3t(Windows Toolbar.tsx merged.inspector):检查器钮并进 ⋯ 菜单 —— 与 Toolbar 用同一份规矩、同一个窗口宽
   *  (菜单打开时现算:moreItems 每次渲染都调这里, 所以不用订阅那三样状态) */
  private inspMerged(): boolean {
    const level: YieldFullLevel = yieldLevel(runBusy(AppStorage.get<string>('runStatus') ?? ''), AppStorage.get<string>('approvalMode') === 'auto', AppStorage.get<string>('hostState') === 'ready')
    return inspectorMerged(this.winW, level)
  }

  /** B13 ⋯ 菜单(Windows moreEntries L114-134 顺序): 新建会话 Ctrl+N / 设置… Ctrl+, / 键盘快捷键 Ctrl+/ / sep / 手机远程控制 / 语言 ▸(中文 ✓ · English) / sep / 检查更新… / 关于 HMH Desktop / sep / 退出 */
  private moreItems(): MenuItem[] {
    const en = this.locale === 'en'
    const list: MenuItem[] = []
    const a = this.mk('more:new', this.L('tb.menuNew')); a.icon = 'square-pen'; a.shortcut = 'Ctrl+N'
    const b = this.mk('settings', this.L('tb.menuSettings')); b.icon = 'settings'; b.shortcut = 'Ctrl+,'
    const c = this.mk('shortcuts', this.L('tb.menuShortcuts')); c.icon = 'keyboard'; c.shortcut = 'Ctrl+/'
    list.push(a, b, c)
    // LOC-F3t:检查器钮并进 ⋯ 菜单(与工具栏上那个钮同文案、同动作、同快捷键;位置同 Windows:新建 / 设置 / 快捷键之后、分隔线之前)
    if (this.inspMerged()) {
      const i = this.mk('toggle-inspector', this.L(this.dockOpen ? 'tb.collapseDock' : 'tb.expandDock')); i.icon = 'panel-right'; i.shortcut = 'Ctrl+Alt+I'
      list.push(i)
    }
    list.push(this.sep('sep-1'))
    const d = this.mk('remote', this.L('tb.menuRemote')); d.icon = 'smartphone'
    // v7 O3-6(监督者 O3-2 审查): 语言 ▸ = 真正的二级子菜单(Windows Toolbar.tsx L120-126 children: 中文 ✓ · English)
    const e = this.mk('lang', this.L('tb.menuLanguage')); e.icon = 'languages'
    const zh = this.mk('lang:zh', '中文'); zh.checked = !en
    const en2 = this.mk('lang:en', 'English'); en2.checked = en
    e.children = [zh, en2]
    list.push(d, e, this.sep('sep-2'))
    const f = this.mk('checkupdate', this.L('tb.menuCheckUpdate')); f.icon = 'refresh'
    const g = this.mk('about', this.L('tb.menuAbout')); g.icon = 'info'
    list.push(f, g, this.sep('sep-3'))
    const h = this.mk('quit', this.L('tb.menuQuit')); h.icon = 'log-out'
    list.push(h)
    return list
  }

  /** FIX-8(④): ⋯ 菜单当前展开的子菜单项(语言 ▸ → [中文 ✓, English]) */
  private moreSubItems(): MenuItem[] {
    for (let i = 0; i < this.moreItems().length; i++) {
      if (this.moreItems()[i].id === this.moreSubId) {
        return this.moreItems()[i].children
      }
    }
    return []
  }

  /** B4 文档菜单(Windows docEntries): 重命名… pencil / 导出 Markdown download / sep / 归档(可恢复) archive */
  private docItems(): MenuItem[] {
    const a = this.mk('doc:rename', this.L('tb.rename')); a.icon = 'pencil'
    const b = this.mk('doc:export', this.L('tb.export')); b.icon = 'download'
    const c = this.mk('doc:archive', this.L('tb.archive')); c.icon = 'archive'
    return [a, b, this.sep('doc-sep'), c]
  }

  /** POL4: 工具栏菜单的可用高度 = 根 Stack 的高(winH + 工具栏)− 菜单顶边 − 下沿留 8(AppMenu.maxH:内容比它高时菜单里能滚) */
  private menuRoomH(top: number): number {
    return this.winH + Metrics.toolbarH - top - 8
  }

  /** B2 ▾ 工作区菜单(Windows App.tsx wsEntries L608-619): 头「选择工作区」/ 每项 name(当前 folder-open+✓, 其它 folder; meta=path) / sep / 添加工作区… plus */
  private wsItemsForMenu(): MenuItem[] {
    const list: MenuItem[] = []
    const head = this.mk('ws-head', this.L('tb.wsPick')); head.disabled = true; head.isLabel = true   // FIX-4(3): 标题行(Windows .menu-label)
    list.push(head)
    const items = this.wsItems
    if (Array.isArray(items)) {
      for (let i = 0; i < items.length; i++) {
        const w = items[i]
        const cur = w.id === this.wsCurrent
        const m = this.mk('ws:' + w.id, w.name)
        m.checked = cur
        m.icon = cur ? 'folder-open' : 'folder'
        m.meta = whereOfPath(w.path)   // POL2/POL3: 与文件页的菜单同一规则 —— 路径放得下就全显示, 放不下只显示所在位置的结尾
        // POL3: 行尾「移除」叉(网页版 .wsx 同款); 当前工作区那行照画但禁用(内核拒删当前工作区)
        m.removeAria = cur ? this.L('dock.wsRemoveOff') : this.L('dock.wsRemoveAria').replace('{n}', w.name)
        m.removeOff = cur
        list.push(m)
      }
    }
    list.push(this.sep('ws-sep'))
    const add = this.mk('ws:add', this.L('tb.wsAdd')); add.icon = 'plus'
    list.push(add)
    return list
  }

  @Builder
  wizardLayer() {
    if (this.wizardOpen) {
      Wizard()
    }
  }


}
