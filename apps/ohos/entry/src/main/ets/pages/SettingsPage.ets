/**
 * v7 O3-8 设置面板(Windows components/SettingsPanel.tsx 1:1):页头 = 图标页签条(通用/外观/内核/审批/模型服务/关于)+ 右上 X;
 * 主体 = 分组(标题 body semibold label2 + 单元格 bgGroupedCell 圆角 10),行 = 左标签 body 13 / 右控件(分段·开关·值)。
 * 六页签行序 / 控件类型 / 默认值逐条对 Windows L116-233。安全:token 只存 preferences,密码框 + 显示/隐藏,绝不打日志。
 * 平台铁律:所有颜色经 tc();无参 @Builder 不随 @State 刷新 → 页签内容直接写在 build() 的 if 分支里。
 */
import { Th, Metrics, Motion } from '../theme/Theme'
import { AppStore } from '../model/AppStore'
import { ApiError, toApiError } from '../net/ApiClient'
import { guardState } from '../model/Guards'
import { t } from '../model/I18n'
import { ApprovalReq, ProviderRow } from '../model/Types'
import { saveProviderThenSelect, providerSavedHint, ProviderInput, SavedHintStrings } from '../model/ModelRoute'
import { validApproval, parseProviderRows, keyTailText, connFail, seg2Value, themeSegValue, themeSegCur, inputPassThrough, panelKeyAction } from '../model/SettingsBiz'
import { evReset, providerInputOf } from '../model/ProviderPresets'
import { setupText } from '../model/ProviderSetupText'
import { KEY } from '../model/Cmdk'
import { LucideIcon } from '../components/LucideIcon'
import { ProviderSetup, dispatchSetup, setupState } from '../components/ProviderSetup'
import { TipAnchor, tipScheduleId, tipHide, tipHover } from '../components/Tooltip'
import { bundleManager } from '@kit.AbilityKit'

/** 页头实高:padding 8 + 页签 36 + 8(见 build 里的页头注释)。面板高度 = 它 + 滚动区内容实高(POL1b,Windows .settings-panel height auto) */
const SHEET_HEAD_H: number = 52

/** 分段控件参数(单对象参数 → 参数变化触发 @Builder 重建) */
interface SegOpts {
  opts: string[]
  cur: string
  pick: (v: string) => void
  /** O3-15 parity: 导出用键(→ id `pr-group-<key>`, 名查 ID_NAMES; 不改可见界面) */
  key?: string
}

/** 分组标题参数 */
interface TitleOpts {
  title: string
}

/** 说明行参数 */
interface NoteOpts {
  text: string
  warn: boolean
}

/** 行内小按钮参数(FIX-31: Windows .btn.sm) */
interface SmBtnOpts {
  label: string
  primary: boolean
  enabled: boolean
  tap: () => void
}

const SET_TAB_IDS: string[] = ['general', 'appearance', 'kernel', 'approval', 'providers', 'about']
const SET_TAB_ICONS: string[] = ['sliders', 'palette', 'cog', 'shield-check', 'sparkles', 'info']
const SET_TAB_LABEL_KEYS: string[] = ['set.tabGeneral', 'set.tabAppearance', 'set.tabKernel', 'set.tabApproval', 'set.tabProviders', 'set.tabAbout']

@Component
export struct SettingsPage {
  @State baseUrl: string = ''
  @State token: string = ''
  @State testing: boolean = false   // FIX-32: 「测试连接」钮已按 Windows 删除; 状态保留给 doTest()(单测 / 日后需要)
  @State testResult: string = ''
  @State testOk: boolean = false
  @State locale: string = 'zh'
  @State theme: string = 'system'
  @State reduceMotion: boolean = false
  @State reduceTransparency: boolean = false
  @State enterSends: boolean = true
  @State providers: ProviderRow[] = []
  @State approvalMode: string = 'ask'
  @State approvalMsg: string = ''
  // 模型服务页(LOC-F3m = Windows App.tsx L101 providerAdding + providerHint):表单本身在 ProviderSetup 组件里, 状态存 AppStorage
  /** 正在添加模型服务 = 出配置组件;否则是「添加模型服务」小钮 */
  @State providerAdding: boolean = false
  /** 保存模型服务之后的那一句(成功 / 失败都走它;Windows providerHint, role=status) */
  @State pvMsg: string = ''
  /** 设置页滚动区的控制器:点「添加模型服务」之后把表单滚进视野(revealProviderForm) */
  private scroller: Scroller = new Scroller()
  @State tab: string = 'general'
  @State tabHover: number = -1
  @State licOpen: string = ''
  @State closeHover: boolean = false   // FIX-32: 关闭钮悬停(平时透明, 悬停才有底色 — 同 Windows .icon-btn)
  @State appVersion: string = ''
  @State checking: boolean = false
  @State connLost: boolean = false
  @StorageProp('localeRev') @Watch('onLocaleRev') localeRev: number = 0
  @StorageProp('themeRev') themeRev: number = 0
  @StorageProp('settingsTabRev') @Watch('onSettingsTabRev') settingsTabRev: number = 0
  // FIX-13: 内核页「连不上」提示要随连接状态刷新 —— 必须用 @StorageProp 读(AppStorage.get() 不登记依赖,
  // 保存后重连成功 sseConnected=true / hostLastError='' 已发布, 但 if (isConnLost()) 不重算 → 橙色提示残留)
  @StorageProp('sseConnected') sseConnected: boolean = false
  @StorageProp('hostLastError') hostLastError: string = ''
  @StorageProp('demoMode') demoMode: boolean = false   // FIX-27: 内核页演示态分支(Windows L143-166 real ? modeReal : modeFake)
  @State pickEntryOpen: boolean = false   // FIX-32: 「选择入口…」展开地址 / 令牌表单(默认收起, 演示 / 真实同一结构)
  private store: AppStore = AppStore.get()

  aboutToAppear(): void {
    this.baseUrl = this.store.baseUrl
    this.token = this.store.token
    this.locale = AppStorage.get<string>('locale') ?? this.store.locale
    this.theme = this.store.theme
    this.reduceMotion = this.store.reduceMotion
    this.reduceTransparency = AppStorage.get<boolean>('reduceTransparency') ?? false
    this.enterSends = AppStorage.get<boolean>('enterSends') ?? true
    const ext = AppStorage.get<string>('settingsTab') ?? ''
    this.tab = ext === '' ? 'general' : ext
    this.loadState()
    this.readVersion()
  }

  /** 工具栏审批徽章 → approval / AppMenu 关于 → about(Index 先写 settingsTab 再 bump rev) */
  private onSettingsTabRev(): void {
    const ext = AppStorage.get<string>('settingsTab') ?? ''
    if (ext !== '') {
      this.tab = ext
    }
  }

  private async readVersion(): Promise<void> {
    try {
      const bi = await bundleManager.getBundleInfoForSelf(bundleManager.BundleFlag.GET_BUNDLE_INFO_DEFAULT)
      this.appVersion = bi.versionName
    } catch (e) {
      this.appVersion = '0.0.0'
    }
  }

  private L(key: string): string {
    return t(key, this.locale === 'en' ? 'en' : 'zh')
  }

  /** FIX-4: 主题取值出口(方法体内读 this.themeRev 登记依赖; 一律方法出口, getter 出口冷启动即崩) */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }

  private tabId(idx: number): string {
    return SET_TAB_IDS[idx]
  }

  private tabLabel(idx: number): string {
    return this.L(SET_TAB_LABEL_KEYS[idx])
  }

  private tabIcon(idx: number): string {
    return SET_TAB_ICONS[idx]
  }

  /** 连接失效判定(SettingsBiz.connFail 同构): 有入口 + SSE 断 + 有错误 → 橙提示; 演示模式(无入口)不算。
   *  FIX-13: 读 this.sseConnected / this.hostLastError(@StorageProp, 方法体内读 = 登记依赖), 不用 AppStorage.get()。 */
  private isConnLost(): boolean {
    return connFail(this.store.baseUrl, this.sseConnected, this.hostLastError)
  }

  private async loadState(): Promise<void> {
    try {
      const st = await this.store.api().getJson<Object>('/api/state')
      const g = guardState(st)
      if (g !== null) {
        const raw = st as Record<string, Object>
        this.approvalMode = g.approval ?? 'ask'
        // 模型服务页: providersDetail(带 keyTail)优先, 无则 providers(带 hasKey)
        const pvd = raw['providersDetail']
        if (pvd instanceof Array) {
          this.providers = parseProviderRows(pvd as object[])
        } else {
          const pv = raw['providers']
          this.providers = parseProviderRows(pv instanceof Array ? pv as object[] : null)
        }
      }
    } catch (e) {
      // 连不上: 内核页由 isConnLost() 显示提示, 不静默回退到演示数据
    }
  }

  /** O3-12 K: localeRev 变化 → 重读 AppStorage */
  private onLocaleRev(): void {
    this.locale = AppStorage.get<string>('locale') ?? this.store.locale
  }

  private setLocale(l: string): void {
    this.locale = l
    this.store.saveLocale(l)
  }

  private setTheme(th: string): void {
    this.theme = th
    this.store.saveTheme(th)
  }

  private setReduceMotion(on: boolean): void {
    this.reduceMotion = on
    this.store.saveReduceMotion(on)
  }

  private setReduceTransparency(on: boolean): void {
    this.reduceTransparency = on
    this.store.saveReduceTransparency(on)
  }

  private setEnterSends(sends: boolean): void {
    this.enterSends = sends
    this.store.saveEnterSends(sends)
  }

  /** O3-9 监督者加项:保存后立即重连(与启动 bootstrap 同一条路径)——改对地址按「保存」即恢复「已连接」,不必等退避或重启。 */
  /** FIX-32: 「选择入口…」= 展开 / 收起地址 / 令牌表单(Windows 弹文件选择器的等价物)。展开时把 store 当前值带进表单, 不带旧的上次编辑 */
  private doPickEntry(): void {
    if (this.pickEntryOpen) {
      this.pickEntryOpen = false
      this.baseUrl = this.store.baseUrl
      this.token = this.store.token
      return
    }
    // 真实态: 把当前连接值带进表单改; 演示态: 地址空(Windows 演示态没有 runtimeEntry, prefs 里保留的地址不回显),
    // 令牌仍带 store 当前值 —— 令牌是鉴权凭据不是入口, 保存时必须原样写回(同 doResetRuntimeAuto 的原则, 否则会把验证机的 token 清掉)
    this.baseUrl = this.demoMode ? '' : this.store.baseUrl
    this.token = this.store.token
    this.testResult = ''
    this.pickEntryOpen = true
  }

  private async doSave(): Promise<void> {
    await this.store.saveConfig(this.baseUrl, this.token)
    this.testResult = this.locale === 'en' ? 'Saved (token persisted on this device)' : '已保存(令牌已持久化到本机)'
    this.testOk = true
    this.pickEntryOpen = false   // FIX-32: 保存即选定入口, 表单收起 → 入口行出现
    this.loadState()
    this.reconnectNow()
  }

  /** 与 Bootstrap.attempt 同路径:GET /api/state 通 → startSse(连上即清 connFail、状态点变绿);不通 → markHostUnreachable。 */
  private reconnectNow(): void {
    if (this.store.baseUrl === '' && !this.store.isDemo()) {
      return
    }
    this.store.api().getJson<Object>('/api/state').then((_st: Object) => {
      this.store.resumeActive()
    }).catch((e: object) => {
      this.store.markHostUnreachable('unreachable: ' + JSON.stringify(e).slice(0, 120))
    })
  }

  /** 错误分类: auth-required / status 0 / 其他(Windows 测试连接同款三分类) */
  private async doTest(): Promise<void> {
    if (this.baseUrl.trim() === '') {
      this.testResult = this.locale === 'en' ? 'Enter the server address first' : '请先填写服务器地址'
      this.testOk = false
      return
    }
    await this.store.saveConfig(this.baseUrl, this.token)
    this.testing = true
    this.testResult = this.locale === 'en' ? 'Connecting…' : '连接中…'
    this.testOk = false
    try {
      const st = await this.store.api().getJson<Object>('/api/state')
      const g = guardState(st)
      if (g === null) {
        this.testResult = this.locale === 'en' ? 'Unexpected response shape' : '响应格式异常'
        this.testOk = false
      } else {
        this.testResult = this.locale === 'en'
          ? `Connected · daemon ${g.daemonVersion} · model ${g.model} · exposure=${g.exposure}`
          : `连接成功 · daemon ${g.daemonVersion} · 模型 ${g.model} · exposure=${g.exposure}`
        this.testOk = true
        this.store.serverState = g
        // O3-9 监督者加项:测试连接成功 → 应用的连接状态同步刷新(状态点变绿、清掉 connFail)
        this.store.markHostReachable()
        this.loadState()
      }
    } catch (e) {
      const err = e instanceof ApiError ? e as ApiError : toApiError(e as object)
      if (err.code === 'auth-required') {
        this.testResult = this.locale === 'en' ? 'Invalid token (403 auth-required); check web.token' : '令牌无效 (403 auth-required),请核对 web.token'
      } else if (err.status === 0) {
        this.testResult = (this.locale === 'en' ? 'Unreachable: ' : '网络不可达: ') + err.message
      } else {
        this.testResult = `HTTP ${err.status}: ${err.message}`
      }
      this.testOk = false
    }
    this.testing = false
  }

  /** FIX-10(第 3 项): 面板内输入框的按键处理 — Esc / Ctrl+, 命中时输入框**自己关面板**。
   *  平台实证(C1/C2): TextInput 聚焦时按键事件不上传到任何祖先(onKeyEvent 返回 false 也不冒泡; Esc 先被 TextInput 消费成失焦),
   *  故不能依赖冒泡到 Index onRootKey / 面板根 panelKey。Windows 行为: 设置开着时 Esc / Ctrl+, 在输入框内亦生效(App.tsx L707-738)。
   *  修饰键本地跟踪 Down/Up(注入键不带修饰位图), 与平台位图取 OR。普通字符键返回 false 保持输入框自身行为。 */
  private inputCtrlHeld: boolean = false

  /** 把刚展开的「添加模型服务」表单滚进视野(Windows: 表单展开后 scrollIntoView({ block: 'start' }), 留 16 的边):
   *  表单顶部(pv-setup)离滚动区(p-settings-scroll)顶部不到 16 就不动;到了就滚到「顶部 + 16」(滚动区自己会停在内容的底边)。
   *  只在展开的这一次做, 用户自己滚动时不打扰。 */
  private revealProviderForm(): void {
    const form = TipAnchor.byId('pv-setup')
    const box = TipAnchor.byId('p-settings-scroll')
    if (form === null || box === null) {
      return
    }
    const delta = form.y - box.y - 16
    if (delta <= 0) {
      return
    }
    try {
      this.scroller.scrollTo({ xOffset: 0, yOffset: this.scroller.currentOffset().yOffset + delta })
    } catch (e) {
      // 滚不动(节点还没出来 / 已经卸载)就算了
    }
  }

  private inputKey(e: KeyEvent): boolean {
    const code = e.keyCode
    if (code === KEY.CTRL_LEFT || code === KEY.CTRL_RIGHT) {
      if (e.type === KeyType.Down) { this.inputCtrlHeld = true } else { this.inputCtrlHeld = false }
      return false
    }
    let ctrl = this.inputCtrlHeld
    try {
      if (e.getModifierKeyState !== undefined) {
        ctrl = ctrl || e.getModifierKeyState(['Ctrl'])
      }
    } catch (err) {
      // 以本地跟踪为准: 注入的普通键不带修饰位图
    }
    if (inputPassThrough(code, ctrl, KEY.ESC) && e.type === KeyType.Down && (code === KEY.ESC || code === KEY.COMMA)) {
      AppStorage.setOrCreate('settingsOpen', false)
      return true
    }
    return false
  }

  /** FIX-10(第 3 项, 复验修法 a): 面板根 Column 自己的按键处理 — TextInput 聚焦时本平台事件不冒泡到 Index 根 onRootKey,
   *  故 SettingsPage 根节点直接挂 onKeyEvent: Esc 关面板; Ctrl+, 面板开着 = 关(Windows App.tsx L707-738 在输入框内亦生效)。
   *  修饰键本地跟踪 Down/Up(注入键不带修饰位图), 与平台位图取 OR。 */
  private panelCtrlHeld: boolean = false

  private panelKey(e: KeyEvent): boolean {
    const code = e.keyCode
    if (code === KEY.CTRL_LEFT || code === KEY.CTRL_RIGHT) {
      if (e.type === KeyType.Down) { this.panelCtrlHeld = true } else { this.panelCtrlHeld = false }
      return false
    }
    let ctrl = this.panelCtrlHeld
    try {
      if (e.getModifierKeyState !== undefined) {
        ctrl = ctrl || e.getModifierKeyState(['Ctrl'])
      }
    } catch (err) {
      // 401 等: 以本地跟踪为准
    }
    if (panelKeyAction(code, ctrl, e.type === KeyType.Down, KEY.ESC, KEY.COMMA) === 'close') {
      AppStorage.setOrCreate('settingsOpen', false)
      return true
    }
    return false
  }

  /** FIX-27: 恢复自动发现 —— Windows resetRuntimeAuto = setRuntime('') 只清入口覆盖回自动发现(App.tsx L380-386), 不动其他配置。
   *  深开鸿等价: 入口覆盖 = 手填的服务地址; 清空 → baseUrl==='' 即演示(AppStore.isDemo)。令牌是鉴权凭据不是入口, 用 store 当前值原样写回(不受表单未保存编辑影响)。 */
  private async doResetRuntimeAuto(): Promise<void> {
    await this.store.saveConfig('', this.store.token)
    this.baseUrl = ''
    this.testResult = ''
    this.pickEntryOpen = false
    this.store.enterDemo()
    AppStorage.setOrCreate('demoRev', (AppStorage.get<number>('demoRev') ?? 0) + 1)
    this.loadState()
  }

  /** 重新配置(安装向导): Windows rerunWizard = 关设置 + 开向导 */
  private doRerunWizard(): void {
    this.store.resetWizard().then(() => {
      AppStorage.setOrCreate('settingsOpen', false)
      AppStorage.setOrCreate('wizardOpen', true)
    })
  }

  // 审批模式: POST /api/config {approval}(Windows switchApproval → bridge.approvalSet)
  private async doApproval(m: string): Promise<void> {
    if (!validApproval(m)) {
      return
    }
    this.approvalMsg = ''
    try {
      const body: ApprovalReq = { approval: m }
      const resp = await this.store.api().postJson<Object>('/api/config', body)
      const o = resp as Record<string, Object>
      if (o['ok'] === true) {
        this.approvalMode = m
      }
    } catch (e) {
      const err = e instanceof ApiError ? e as ApiError : toApiError(e as object)
      this.approvalMsg = `HTTP ${err.status}: ${err.message}`
    }
  }

  /** 配置模型服务那一块的文案(单独一张表, 在 model/ProviderSetupText.ets;同 Windows 的 settings.setup*) */
  private T(key: string): string {
    return setupText(key, this.locale)
  }

  /** 保存模型服务(LOC-F3m = Windows App.tsx L506-524 saveProvider;选用那一步是 LOC-F2a):四项取自配置组件的状态,
   *  名称 / 接口地址 / 模型有空的 = 还不能保存(按钮也是灰的);apiKey 空 = 不传字段 = 保留已存密钥。
   *  失败 → set.saveFailed({e});成功 → providerSavedHint 出一句结果、清表单(密钥不留在内存里的表单上)、收回成「添加模型服务」钮、刷新。 */
  private async doSaveProvider(): Promise<void> {
    const input = providerInputOf(setupState())
    if (input === null) {
      this.pvMsg = this.L('set.required')
      return
    }
    const res = await saveProviderThenSelect(this.store.api(), { name: input.name, baseUrl: input.baseUrl, model: input.model, apiKey: input.apiKey })
    if (!res.ok) {
      this.pvMsg = this.L('set.saveFailed').replace('{e}', res.error)
      return
    }
    const S: SavedHintStrings = {
      savedAndSelected: this.L('set.savedAndSelected'), saved: this.L('set.saved'),
      modelKept: this.L('set.modelKept'), savedSelectFailed: this.L('set.savedSelectFailed')
    }
    this.pvMsg = providerSavedHint(res, S)
    dispatchSetup(evReset())
    this.providerAdding = false
    this.loadState()
  }

  /** 关于页「检查更新…」: 发信号让 Index 代跑(O3-2 B14 checkUpdate, 结果 Toast) */
  private requestUpdateCheck(): void {
    if (this.checking) {
      return
    }
    this.checking = true
    AppStorage.setOrCreate('updateReq', 'check')
    AppStorage.setOrCreate('updateReqRev', (AppStorage.get<number>('updateReqRev') ?? 0) + 1)
    setTimeout(() => {
      this.checking = false
    }, 8000)
  }

  private toggleLicense(id: string): void {
    this.licOpen = this.licOpen === id ? '' : id
  }

  /** 行内小按钮(Windows .btn.sm L79: min-height 22 / padding 0 8 / 圆角 6 / callout 12; .btn L59-66: 边框 + 阴影 + bgElevated)。
   *  FIX-31: 旧写法 Button().height(28) 带系统默认内边距(宽 +11~17 / 高 +6) → 对齐 Windows */
  @Builder
  smBtn(o: SmBtnOpts) {
    Button(o.label)
      .fontSize(Metrics.fontCallout)
      .fontColor(this.tc(o.primary ? Th.c.onBrand : Th.c.label))
      .fontWeight(o.primary ? FontWeight.Medium : FontWeight.Regular)
      .height(Metrics.controlHSm)
      .padding({ left: 8, right: 8, top: 0, bottom: 0 })
      .borderRadius(Metrics.radiusSm)
      .linearGradient(Th.solid(this.tc(o.primary ? Th.c.accent : Th.c.bgElevated)))
      .border(o.primary ? { width: 0 } : { width: 1, color: this.tc(Th.c.stroke) })   // FIX-40: Windows .btn = 0.5px --hmh-border(12% 黑) → 1px 满色
      .shadow(o.primary ? { radius: 0, color: Color.Transparent, offsetY: 0 } : { radius: Th.shadow('sm').radius, color: this.tc(Th.shadow('sm').color), offsetX: 0, offsetY: Th.shadow('sm').offsetY, type: ShadowType.BLUR })   // FIX-41 B.2: Windows .btn = shadow-sm(app.css L63); primary 无投影
      .enabled(o.enabled)
      .onClick(() => o.tap())
  }

  /** 许可行折叠标记(Windows <summary> 浏览器默认): 实心小三角, 文字色; 展开时顺时针转 90°(向下) */
  @Builder
  licMarker(open: boolean) {
    // FIX-36: Windows <summary> 标记贴行左缘(三角 x 306-312, 文字 x 321 起): 框宽 8、三角贴左, Row space 7
    Polygon({ width: 8, height: 16 })
      .points([[0, 3.5], [0, 12.5], [8, 8]])   // FIX-36: 8x16 框内 8x9, 贴左、垂直居中
      .fill(this.tc(Th.c.label))
      .width(8).height(16)
      .rotate({ angle: open ? 90 : 0, centerX: 4, centerY: 8 })   // 展开顺时针转 90°(向下)
      .accessibilityLevel('no')   // Windows <summary> 的 ::marker 不进 a11y 树, 导出名不含三角
      .animation({ duration: 120, curve: Curve.EaseOut })
  }

  /** 分组标题(Windows .settings-section: body 13 semibold label-secondary, padding 0 4) */
  @Builder
  groupTitle(o: TitleOpts) {
    Text(o.title)
      .fontSize(Metrics.fontBody)
      .lineHeight(Metrics.bodyLH)   // FIX-31: Windows 13/16 行高(默认行高 22 → 标题块多 6px)
      .fontWeight(600)
      .fontColor(this.tc(Th.c.label2))
      .margin({ left: 4, right: 4, bottom: -8 })   // FIX-31: .settings-section padding 0 4 → 文字 x = 面板左+14+4(Windows 298); Windows .settings-group gap 6(标题→卡片) vs 外层 space 14 → -8 抵消
      .alignSelf(ItemAlign.Start)
  }

  /** 分段控件(Windows app.css .seg: inline-flex 贴合内容 gap 2 h24 padding 2 圆角 8 fill-secondary;
   *  button padding 0 10 圆角 6 callout 12/15 label; 选中 500 + 滑块 segment-on + 阴影; 200ms 过渡。
   *  FIX-26: 去 layoutWeight/width 100%, 行内由 space-between 右对齐) */
  @Builder
  segmented(o: SegOpts) {
    Row({ space: 2 }) {
      ForEach(o.opts, (s: string) => {
        Text(s)
          .fontSize(Metrics.fontCallout)
          .lineHeight(Metrics.calloutLH)
          .fontColor(this.tc(Th.c.label))
          .fontWeight(o.cur === s ? FontWeight.Medium : FontWeight.Regular)
          .textAlign(TextAlign.Center)
          .height(Metrics.segmentedH - 4)   // 20 = .seg h24 border-box − padding 2×2(win button h 20)
          .padding({ left: 10, right: 10 })
          .borderRadius(Metrics.radiusSm)
          .backgroundColor(o.cur === s ? this.tc(Th.c.segmentOn) : Color.Transparent)
          .shadow(o.cur === s ? { radius: 2, color: '#1f000000', offsetY: 1 } : { radius: 0, color: Color.Transparent, offsetY: 0 })
          .animation({ duration: Th.dur(Motion.base), curve: Motion.easeOut })
          .onClick(() => o.pick(s))
      }, (s: string) => s)
    }
    .height(Metrics.segmentedH)        // 24(app.css .seg height 24, border-box)
    .padding(2)
    .backgroundColor(this.tc(Th.c.fillSecondary))
    .borderRadius(Metrics.radiusMd)
    .id('pr-group-' + (o.key ?? ''))   // O3-15 parity: role=group, 名 = 行标签(查 ID_NAMES)
  }

  /** 说明行(Windows .settings-note: callout 12, label-secondary, padding 0 4; .warning 橙 + 三角图标) */
  @Builder
  note(o: NoteOpts) {
    Row({ space: 6 }) {
      if (o.warn) {
        LucideIcon({ name: 'triangle-alert', side: 12, color: this.tc(Th.c.orangeText) })
      }
      Text(o.text)
        .fontSize(Metrics.fontCallout)
        .lineHeight(Metrics.calloutLH * 1.3)
        .fontColor(this.tc(o.warn ? Th.c.orangeText : Th.c.label2))
        .layoutWeight(1)
    }
    .width('100%')
    .padding({ left: 4, right: 4 })
    .alignItems(VerticalAlign.Top)
    .justifyContent(FlexAlign.Start)
  }

  // ================= build =================
  build() {
    Column({ space: 0 }) {
      // 页头(Windows .sheet-head L83: padding 8 10 8 12, gap 8, 首页签 margin-left -4 → 页签 0 起点 = 面板左+8, 头高 8+36+8=52; bgElevated 底 0.5 separator)
      // FIX-31: 旧值 space 8 + 内 padding-left 8 + 外 padding-left 10(起点 +18) / 高 62 → 对齐 Windows
      Row({ space: 8 }) {
            Row({ space: 0 }) {
              ForEach([0, 1, 2, 3, 4, 5], (idx: number) => {
                Row() {
                  Row() {
                    LucideIcon({ name: this.tabIcon(idx), side: 16, color: this.tab === this.tabId(idx) ? this.tc(Th.c.label) : this.tc(Th.c.label2) })
                  }
                  .width(28)
                  .height(24)
                  .justifyContent(FlexAlign.Center)
                  .alignItems(VerticalAlign.Center)
                  .borderRadius(Metrics.radiusSm)
                  .linearGradient(Th.solid(this.tab === this.tabId(idx) ? this.tc(Th.c.accentFill) : Color.Transparent))
                }
                .width(36)
                .height(36)
                .justifyContent(FlexAlign.Center)
                .alignItems(VerticalAlign.Center)
                .borderRadius(Metrics.radiusMd)
                .backgroundColor(this.tabHover === idx ? this.tc(Th.c.fillTertiary) : Color.Transparent)
                .accessibilityText(this.tabLabel(idx))
                .id('tip-set-' + idx)
                .onHover((h: boolean) => {
                  this.tabHover = h ? idx : -1
                  if (h) {
                    tipScheduleId(this.tabLabel(idx), 'tip-set-' + idx)
                  } else {
                    tipHide()
                  }
                })
                .onClick(() => {
                  tipHide()
                  const id = this.tabId(idx)
                  this.tab = id
                  AppStorage.setOrCreate('settingsTab', id)
                })
              }, (idx: number): string => String(idx))
            }
            .layoutWeight(1)   // LOC-F3q: 占满页头剩余宽度(原先写死 510, 面板变窄时关闭钮会被挤出面板)
            .height(36)
            .alignItems(VerticalAlign.Center)
          // FIX-32: 关闭钮在页头最右端(Windows .sheet-head space-between: 钮 [834,43,36,36], × 中心 x≈852)
          // 平时透明, 悬停 fillTertiary(Windows .icon-btn:hover::before); 视觉胶囊 28 在 36 命中区里
          Row() {
            Row() { LucideIcon({ name: 'x', side: 16, color: this.tc(this.closeHover ? Th.c.label : Th.c.label2) }) }   // LOC-F3h:Windows SettingsPanel.tsx L112 默认 16(原先是 15)
              .justifyContent(FlexAlign.Center)
              .width(Metrics.iconBtn)
              .height(Metrics.iconBtn)
              .borderRadius(Metrics.radiusMd)
              .backgroundColor(this.closeHover ? this.tc(Th.c.fillTertiary) : Color.Transparent)
          }
          .justifyContent(FlexAlign.Center)
          .width(Metrics.iconBtnHit)
          .height(Metrics.iconBtnHit)
          .borderRadius(Metrics.radiusMd)
          .id('settings-close')   // FIX-32: 结构导出用(两端都有, 坐标可比)
          .onHover((h: boolean) => { this.closeHover = h; tipHover('settings-close', this.L('set.closeAria'), h) })
          .onClick(() => { tipHide(); AppStorage.setOrCreate('settingsOpen', false) })
      }
      .padding({ left: 8, right: 10, top: 8, bottom: 8 })
      .width('100%')
      .height(52)
      .justifyContent(FlexAlign.SpaceBetween)   // FIX-32: Windows .sheet-head space-between → 关闭钮贴右端
      .backgroundColor(this.tc(Th.c.bgElevated))
      .border({ width: { bottom: 0.5 }, color: this.tc(Th.c.separator) })
      .id('p-settings-tabs')   // O3-13 parity: 设置页签条

      // 主体(Windows .sheet-body: padding 14, 组间 14; 可滚动)
      Scroll(this.scroller) {
        Column({ space: 14 }) {

          if (this.tab === 'general') {
            // ---- 通用(Windows L116-135): 语言 / Enter 键行为 / 减弱动效 / 减少透明度 ----
            this.groupTitle({ title: this.L('set.groupGeneral') })
            Column({ space: 0 }) {
              Row({ space: 12 }) {
                Text(this.L('set.lang')).fontSize(Metrics.fontBody).lineHeight(Metrics.bodyLH).fontColor(this.tc(Th.c.label)).layoutWeight(1)
                this.segmented({ opts: ['中文', 'English'], cur: this.locale === 'en' ? 'English' : '中文', pick: (v: string): void => this.setLocale(v === 'English' ? 'en' : 'zh'), key: 'set.lang' })
              }
              .width('100%').height(36).padding({ left: 12, right: 12 }).alignItems(VerticalAlign.Center)

              Divider().strokeWidth(1).color(this.tc(Th.c.hairline)).margin({ left: 12, top: 1, bottom: -2 })
              Row({ space: 12 }) {
                Text(this.L('set.enterBehavior')).fontSize(Metrics.fontBody).lineHeight(Metrics.bodyLH).fontColor(this.tc(Th.c.label)).layoutWeight(1)
                this.segmented({ opts: [this.L('set.send'), this.L('set.newline')], cur: this.enterSends ? this.L('set.send') : this.L('set.newline'), pick: (v: string): void => this.setEnterSends(v === this.L('set.send')), key: 'set.enterBehavior' })
              }
              .width('100%').height(36).padding({ left: 12, right: 12 }).alignItems(VerticalAlign.Center)

              Divider().strokeWidth(1).color(this.tc(Th.c.hairline)).margin({ left: 12, top: 1, bottom: -2 })
              Row({ space: 12 }) {
                Text(this.L('set.reduceMotion')).fontSize(Metrics.fontBody).lineHeight(Metrics.bodyLH).fontColor(this.tc(Th.c.label)).layoutWeight(1)
                Toggle({ type: ToggleType.Switch, isOn: this.reduceMotion })
                  .selectedColor(this.tc(Th.c.green))   // FIX-35: Windows .toggle[aria-checked='true'] background --hmh-green(浅 #34c759 / 深 #30d158) = Th.c.green; 旧 accent 蓝
                  .switchPointColor(Th.c.toggleKnob)   // FIX-35: 钮白(Windows --hmh-toggle-knob #fff)
                  .switchStyle({   // FIX-36: 圆钮 20px(Windows app.css L103-106 圆钮 20x20 在 (1,1)); 关闭态轨道 fillSecondary(浅 rgb(0 0 0/6%)=F0F0F0 / 深 12% 白), 替掉系统默认 0x337F7F7F
                    pointRadius: Metrics.toggleKnob / 2,
                    pointColor: Th.c.toggleKnob,   // FIX-38: 试 switchStyle.pointColor(与 switchPointColor 是两个入口; 深色下圆钮 #E5E5E5 → 目标 #FFFFFF)
                    unselectedColor: this.tc(Th.c.fillSecondary),
                    trackBorderRadius: Metrics.toggleH / 2
                  })
                  .width(Metrics.toggleW).height(Metrics.toggleH)
                  .borderRadius(Metrics.toggleH / 2)   // FIX-35: 轨道圆角 full, 描边沿胶囊
                  .border({ width: 0.5, color: this.tc(Th.c.toggleStroke) })   // FIX-35: Windows inset 0 0 0 0.5 border(浅 黑 12% / 深 白 16%)
                  .margin({ right: 0 })   // FIX-35: FIX-31 的 -3 让轨道 x 819–857(Windows 816–854), 归 0 → 左移 3
                  .id('pr-switch-set.reduceMotion')   // O3-15 parity: role=switch, 名 = 行标签
                  .onHover((h: boolean) => { tipHover('pr-switch-set.reduceMotion', this.L('set.reduceMotion'), h) })
                  .onChange((v: boolean) => { tipHide(); this.setReduceMotion(v) })
              }
              .width('100%').height(36).padding({ left: 12, right: 12 }).alignItems(VerticalAlign.Center)

              Divider().strokeWidth(1).color(this.tc(Th.c.hairline)).margin({ left: 12, top: 1, bottom: -2 })
              Row({ space: 12 }) {
                Text(this.L('set.reduceTransparency')).fontSize(Metrics.fontBody).lineHeight(Metrics.bodyLH).fontColor(this.tc(Th.c.label)).layoutWeight(1)
                Toggle({ type: ToggleType.Switch, isOn: this.reduceTransparency })
                  .selectedColor(this.tc(Th.c.green))   // FIX-35: 同上
                  .switchPointColor(Th.c.toggleKnob)
                  .switchStyle({   // FIX-36: 圆钮 20px(Windows app.css L103-106 圆钮 20x20 在 (1,1)); 关闭态轨道 fillSecondary(浅 rgb(0 0 0/6%)=F0F0F0 / 深 12% 白), 替掉系统默认 0x337F7F7F
                    pointRadius: Metrics.toggleKnob / 2,
                    pointColor: Th.c.toggleKnob,   // FIX-38: 试 switchStyle.pointColor(与 switchPointColor 是两个入口; 深色下圆钮 #E5E5E5 → 目标 #FFFFFF)
                    unselectedColor: this.tc(Th.c.fillSecondary),
                    trackBorderRadius: Metrics.toggleH / 2
                  })
                  .width(Metrics.toggleW).height(Metrics.toggleH)
                  .borderRadius(Metrics.toggleH / 2)
                  .border({ width: 0.5, color: this.tc(Th.c.toggleStroke) })
                  .margin({ right: 0 })   // FIX-35: 同上, 轨道 x 816 = Windows
                  .id('pr-switch-set.reduceTransparency')   // O3-15 parity
                  .onHover((h: boolean) => { tipHover('pr-switch-set.reduceTransparency', this.L('set.reduceTransparency'), h) })
                  .onChange((v: boolean) => { tipHide(); this.setReduceTransparency(v) })
              }
              .width('100%').height(36).padding({ left: 12, right: 12 }).alignItems(VerticalAlign.Center)
            }
            .width('100%')
            .padding({ top: 4, bottom: 4 })
            .backgroundColor(this.tc(Th.c.bgGroupedCell))
            .borderRadius(Metrics.radiusCard)
            .shadow({ radius: Th.shadow('sm').radius, color: this.tc(Th.shadow('sm').color), offsetX: 0, offsetY: Th.shadow('sm').offsetY, type: ShadowType.BLUR })   // FIX-41 B.2: Windows .settings-cell = shadow-sm(panels.css L88)
          }

          if (this.tab === 'appearance') {
            // ---- 外观(Windows L136-142): 外观(跟随系统 | 浅色 | 深色) ----
            this.groupTitle({ title: this.L('set.groupAppearance') })
            Column({ space: 0 }) {
              Row({ space: 12 }) {
                Text(this.L('set.theme')).fontSize(Metrics.fontBody).lineHeight(Metrics.bodyLH).fontColor(this.tc(Th.c.label)).layoutWeight(1)
                this.segmented({ opts: [this.L('set.themeSystem'), this.L('set.themeLight'), this.L('set.themeDark')], cur: themeSegCur(this.theme, this.L('set.themeSystem'), this.L('set.themeLight'), this.L('set.themeDark')), pick: (v: string): void => this.setTheme(themeSegValue(v, this.L('set.themeSystem'), this.L('set.themeLight'))), key: 'set.theme' })
              }
              .width('100%').height(36).padding({ left: 12, right: 12 }).alignItems(VerticalAlign.Center)
            }
            .width('100%')
            .padding({ top: 4, bottom: 4 })
            .backgroundColor(this.tc(Th.c.bgGroupedCell))
            .borderRadius(Metrics.radiusCard)
            .shadow({ radius: Th.shadow('sm').radius, color: this.tc(Th.shadow('sm').color), offsetX: 0, offsetY: Th.shadow('sm').offsetY, type: ShadowType.BLUR })   // FIX-41 B.2: Windows .settings-cell = shadow-sm(panels.css L88)
          }

          if (this.tab === 'kernel') {
            // ---- 内核(Windows L143-166): 组「运行时(hmharness 连接)」: 模式 / 入口(仅设置了入口时)/ 操作钮; 失效提示; shareNote ----
            // FIX-32: 不分演示 / 真实, 与 Windows 同一个无条件结构 —— 模式行只差文字; 三钮同序同位
            // FIX-27 遗留的「真实态 = 地址 / 令牌 / 保存 / 测试连接常驻」已删: Windows 没有地址 / 令牌输入框。
            // 深开鸿无本机可执行文件可挑, 「选择入口…」= 展开等价表单(填服务地址), 默认收起(FIX-32)
            this.groupTitle({ title: this.L('set.runtimeSection') })
            Column({ space: 0 }) {
              Row({ space: 12 }) {
                Text(this.L('set.mode')).fontSize(Metrics.fontBody).lineHeight(Metrics.bodyLH).fontColor(this.tc(Th.c.label)).layoutWeight(1)
                // FIX-32: Windows .settings-value(panels.css L95)= 常规字重、次要色
                Text(this.demoMode ? this.L('set.modeFake') : this.L('set.modeReal'))
                  .fontSize(Metrics.fontBody).lineHeight(Metrics.bodyLH).fontWeight(FontWeight.Normal)
                  .fontColor(this.tc(Th.c.label2))
              }
              .width('100%').height(36).padding({ left: 12, right: 12 }).alignItems(VerticalAlign.Center)

              // FIX-32: Windows L147-151 入口行只在 runtimeEntry != null 时出现; 深开鸿的「入口」= 当前实际连接的服务地址。
              // isDemo() = demoActive || baseUrl === '': 演示态(内存开关)可以同时保留保存过的 baseUrl(prefs 不动), 所以必须加 !demoMode
              if (!this.demoMode && this.store.baseUrl !== '') {
                Divider().strokeWidth(1).color(this.tc(Th.c.hairline)).margin({ left: 12, top: 1, bottom: -2 })
                Row({ space: 12 }) {
                  Text(this.L('set.entry')).fontSize(Metrics.fontBody).lineHeight(Metrics.bodyLH).fontColor(this.tc(Th.c.label)).layoutWeight(1)
                  // Windows 用 <code class="runtime-entry">(等宽 + 轻填充胶囊); 令牌永不回显, 这里只有地址
                  Text(this.store.baseUrl)
                    .fontSize(Metrics.fontCallout).fontColor(this.tc(Th.c.label2))
                    .fontFamily('monospace')
                    .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                    .constraintSize({ maxWidth: 300 })
                    .id('tip-set-runtime')
                    .onHover((h: boolean) => { tipHover('tip-set-runtime', this.store.baseUrl, h) })
                }
                .width('100%').height(36).padding({ left: 12, right: 12 }).alignItems(VerticalAlign.Center)
              }

              Divider().strokeWidth(1).color(this.tc(Th.c.hairline)).margin({ left: 12, top: 1, bottom: -2 })
              // FIX-31: .settings-actions(panels.css L98)= gap 8 / padding 8 12; 钮 = .btn.sm 22 高(Windows 钮 [306,172,76,22] / [390,172,90,22] / [488,172,123,22])
              // Windows: 前两钮 disabled={runtimeBusy}, 深开鸿无忙态恒可用; 第三钮不受忙态禁用
              Row({ space: 8 }) {
                this.smBtn({ label: this.L('set.pickEntry'), primary: false, enabled: true, tap: (): void => { this.doPickEntry() } })
                this.smBtn({ label: this.L('set.resetAuto'), primary: false, enabled: true, tap: (): void => { this.doResetRuntimeAuto() } })
                this.smBtn({ label: this.L('set.rerunWizard'), primary: false, enabled: true, tap: (): void => { this.doRerunWizard() } })
              }
              .width('100%').padding({ left: 12, right: 12, top: 8, bottom: 8 }).alignItems(VerticalAlign.Center)

              // FIX-32: 地址 / 令牌表单默认收起, 点「选择入口…」才展开(Windows 弹文件选择器挑入口的等价物); 再点同一钮收起
              if (this.pickEntryOpen) {
                Divider().strokeWidth(1).color(this.tc(Th.c.hairline)).margin({ left: 12, top: 1, bottom: -2 })
                Column({ space: 8 }) {
                  Text(this.locale === 'en' ? 'Server address (LAN)' : '服务器地址(LAN)')
                    .fontSize(Metrics.fontCallout).fontColor(this.tc(Th.c.label2)).alignSelf(ItemAlign.Start)
                  TextInput({ text: this.baseUrl, placeholder: 'http://192.168.161.1:7788' })
                    .fontSize(Metrics.fontBody)
                    .fontColor(this.tc(Th.c.label))
                    .placeholderColor(this.tc(Th.c.label3))
                    .height(Metrics.inputH)
                    .width('100%')
                    .backgroundColor(this.tc(Th.c.bgElevated))   // FIX-40: Windows .text-field = 白底 bg-elevated + 0.5px --hmh-border(灰底 / #d2d2d7 是旧写法)
                    .border({ width: 1, color: this.tc(Th.c.stroke) })
                    .borderRadius(Metrics.radiusSm)
                    .padding({ top: 0, bottom: 0, left: 8, right: 8 })   // LOC-F3p:上下显式写 0(省略时这个平台的默认值很大,高度不足 32 的输入框文字会被上下裁掉)
                    .id('set-url')
                    .onChange((v: string) => { this.baseUrl = v.trim() })
                    .onKeyEvent((e: KeyEvent): boolean => { return this.inputKey(e) })
                }
                .width('100%').padding({ left: 12, right: 12, top: 8 }).alignItems(HorizontalAlign.Start)

                Column({ space: 8 }) {
                  Text(this.locale === 'en' ? 'Access token (x-hmh-key)' : '访问令牌(x-hmh-key)')
                    .fontSize(Metrics.fontCallout).fontColor(this.tc(Th.c.label2)).alignSelf(ItemAlign.Start)
                  // FIX-32: Windows type="password" 恒遮无显隐控件 → 恒 Password + 关掉 ArkUI 自带眼睛图标; 旧「显示 / 隐藏」文字钮已删
                  TextInput({ text: this.token, placeholder: this.locale === 'en' ? 'web.token (config.json)' : 'web.token(config.json)' })
                    .type(InputType.Password)
                    .showPasswordIcon(false)
                    .fontSize(Metrics.fontBody)
                    .fontColor(this.tc(Th.c.label))
                    .placeholderColor(this.tc(Th.c.label3))
                    .height(Metrics.inputH)
                    .width('100%')
                    .backgroundColor(this.tc(Th.c.bgElevated))   // FIX-40: Windows .text-field = 白底 bg-elevated + 0.5px --hmh-border(灰底 / #d2d2d7 是旧写法)
                    .border({ width: 1, color: this.tc(Th.c.stroke) })
                    .borderRadius(Metrics.radiusSm)
                    .padding({ top: 0, bottom: 0, left: 8, right: 8 })   // LOC-F3p:上下显式写 0(省略时这个平台的默认值很大,高度不足 32 的输入框文字会被上下裁掉)
                    .id('set-token')
                    .onChange((v: string) => { this.token = v.trim() })
                    .onKeyEvent((e: KeyEvent): boolean => { return this.inputKey(e) })
                }
                .width('100%').padding({ left: 12, right: 12, top: 8 }).alignItems(HorizontalAlign.Start)

                // Windows 挑定入口即生效(无保存钮); 深开鸿表单需要一个提交动作 → 只留「保存」(接通地址必需, 见 RESUME FIX-32 理由)
                Row({ space: 8 }) {
                  Button(this.locale === 'en' ? 'Save' : '保存')
                    .fontSize(Metrics.fontCallout).height(Metrics.inputH)
                    .fontColor(this.tc(Th.c.label)).backgroundColor(this.tc(Th.c.fillSecondary))
                    .onClick(() => this.doSave())
                  if (this.testResult !== '') {
                    Text(this.testResult)
                      .fontSize(Metrics.fontCallout).fontColor(this.tc(this.testOk ? Th.c.greenText : Th.c.orangeText))
                      .layoutWeight(1)
                  }
                  Blank()
                }
                .width('100%').padding({ left: 12, right: 12, top: 8, bottom: 8 }).alignItems(VerticalAlign.Center)
              } else if (this.testResult !== '' && !this.testOk) {
                // 收起态仍要能看到「连接失败」类结果(Windows runtimeFallback note 的等价位置)
                Text(this.testResult)
                  .fontSize(Metrics.fontCallout).fontColor(this.tc(Th.c.orangeText))
                  .width('100%').padding({ left: 12, right: 12, top: 6, bottom: 8 })
              }
            }
            .width('100%')
            .padding({ top: 4, bottom: 4 })   // FIX-31: Windows .settings-cell padding 4 0(表单自带底 8)
            .backgroundColor(this.tc(Th.c.bgGroupedCell))
            .borderRadius(Metrics.radiusCard)
            .shadow({ radius: Th.shadow('sm').radius, color: this.tc(Th.shadow('sm').color), offsetX: 0, offsetY: Th.shadow('sm').offsetY, type: ShadowType.BLUR })   // FIX-41 B.2: Windows .settings-cell = shadow-sm(panels.css L88)

            if (this.isConnLost()) {
              this.note({ text: this.L('set.connFailNote'), warn: true })
            }
            this.note({ text: this.L('set.shareNote'), warn: false })
          }

          if (this.tab === 'approval') {
            // ---- 审批(Windows L167-186): 组「审批模式」: 分段 ask|auto / 自动批准状态行; autoNote(auto 时 warning 橙); runtimeWriteSection ----
            this.groupTitle({ title: this.L('set.approvalMode') })
            Column({ space: 0 }) {
              Row({ space: 12 }) {
                Text(this.L('set.approvalMode')).fontSize(Metrics.fontBody).lineHeight(Metrics.bodyLH).fontColor(this.tc(Th.c.label)).layoutWeight(1)
                this.segmented({ opts: [this.L('set.ask'), this.L('set.auto')], cur: this.approvalMode === 'auto' ? this.L('set.auto') : this.L('set.ask'), pick: (v: string): void => { this.doApproval(seg2Value(v, this.L('set.ask'), 'ask', 'auto')) }, key: 'set.approvalMode' })
              }
              .width('100%').height(36).padding({ left: 12, right: 12 }).alignItems(VerticalAlign.Center)

              Divider().strokeWidth(1).color(this.tc(Th.c.hairline)).margin({ left: 12, top: 1, bottom: -2 })
              Row({ space: 12 }) {
                Text(this.L('set.autoState')).fontSize(Metrics.fontBody).lineHeight(Metrics.bodyLH).fontColor(this.tc(Th.c.label)).layoutWeight(1)
                Row({ space: 6 }) {
                  LucideIcon({ name: this.approvalMode === 'auto' ? 'triangle-alert' : 'shield-check', side: 12, color: this.tc(this.approvalMode === 'auto' ? Th.c.orangeText : Th.c.label2) })
                  Text(this.approvalMode === 'auto' ? this.L('set.stateOn') : this.L('set.stateOff'))
                    .fontSize(Metrics.fontCallout).lineHeight(Metrics.calloutLH)
                    .fontColor(this.tc(this.approvalMode === 'auto' ? Th.c.orangeText : Th.c.label2))
                }
                .alignItems(VerticalAlign.Center)
              }
              .width('100%').height(36).padding({ left: 12, right: 12 }).alignItems(VerticalAlign.Center)
            }
            .width('100%')
            .padding({ top: 4, bottom: 4 })
            .backgroundColor(this.tc(Th.c.bgGroupedCell))
            .borderRadius(Metrics.radiusCard)
            .shadow({ radius: Th.shadow('sm').radius, color: this.tc(Th.shadow('sm').color), offsetX: 0, offsetY: Th.shadow('sm').offsetY, type: ShadowType.BLUR })   // FIX-41 B.2: Windows .settings-cell = shadow-sm(panels.css L88)

            if (this.approvalMsg !== '') {
              this.note({ text: this.approvalMsg, warn: true })
            }
            this.note({ text: this.L('set.autoNote'), warn: this.approvalMode === 'auto' })
            this.note({ text: this.L('set.runtimeWriteSection'), warn: false })
          }

          if (this.tab === 'providers') {
            // ---- 模型服务(Windows SettingsPanel.tsx L181-206): 组 Provider 列表 / 组「添加模型服务」(配置组件或小钮) / 保存结果那一句 ----
            this.groupTitle({ title: this.L('set.providerSection') })
            Column({ space: 0 }) {
              ForEach(this.providers, (p: ProviderRow) => {
                Row({ space: 10 }) {
                  Text(p.name).fontSize(Metrics.fontBody).lineHeight(Metrics.bodyLH).fontWeight(600).fontColor(this.tc(Th.c.label))
                  Text(p.model).fontSize(Metrics.fontCallout).lineHeight(Metrics.calloutLH).fontColor(this.tc(Th.c.label2)).layoutWeight(1)
                    .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                  Text(keyTailText(p.hasKey, p.keyTail, this.L('set.hasKey'), this.L('set.noKey'))).id('pv-key-' + this.providers.indexOf(p))
                    .fontSize(Metrics.fontCallout).lineHeight(Metrics.calloutLH).fontColor(this.tc(p.hasKey === true ? Th.c.greenText : Th.c.label2))
                }
                .width('100%').padding({ left: 12, right: 12, top: 6, bottom: 6 })   // FIX-31: .provider-row L106 padding 6 12 无最小高(行高 16+12=28, Windows 行距 28; 旧 minHeight 36)
                .alignItems(VerticalAlign.Center)
                Divider().strokeWidth(1).color(this.tc(Th.c.hairline)).margin({ left: 12, top: 1, bottom: -2 })   // .provider-row + .provider-row::before(Windows 有发丝线)
              }, (p: ProviderRow) => p.name)
              if (this.providers.length === 0) {
                Row() {
                  Text(this.L('set.noProvider')).fontSize(Metrics.fontBody).lineHeight(Metrics.bodyLH).fontColor(this.tc(Th.c.label2))
                }
                .width('100%').height(36).padding({ left: 12, right: 12 }).alignItems(VerticalAlign.Center)
              }
            }
            .width('100%')
            .padding({ top: 4, bottom: 4 })
            .backgroundColor(this.tc(Th.c.bgGroupedCell))
            .borderRadius(Metrics.radiusCard)
            .shadow({ radius: Th.shadow('sm').radius, color: this.tc(Th.shadow('sm').color), offsetX: 0, offsetY: Th.shadow('sm').offsetY, type: ShadowType.BLUR })   // FIX-41 B.2: Windows .settings-cell = shadow-sm(panels.css L88)

            // Windows SettingsPanel.tsx L193-203:正在添加、或一个服务商都没有 → 组里是配置组件(带保存钮);否则是带「+」的小钮。
            //   Windows L204:保存结果那一句在最后(settings-note role=status, 无图标)
            if (this.providerAdding || this.providers.length === 0) {
              this.groupTitle({ title: this.T('setupAdd') })
              Column() {
                ProviderSetup({
                  locale: this.locale, saveLabel: this.T('setupSave'),
                  onSave: (): void => { this.doSaveProvider() },
                  onInputKey: (e: KeyEvent): boolean => this.inputKey(e)
                })
              }
              .width('100%')
              .padding({ top: 4, bottom: 4 })
              .backgroundColor(this.tc(Th.c.bgGroupedCell))
              .borderRadius(Metrics.radiusCard)
              .shadow({ radius: Th.shadow('sm').radius, color: this.tc(Th.shadow('sm').color), offsetX: 0, offsetY: Th.shadow('sm').offsetY, type: ShadowType.BLUR })   // FIX-41 B.2: Windows .settings-cell = shadow-sm(panels.css L88)
            } else {
              // .provider-add-row(panels.css L110): 行内边距 0 2;钮 = .btn.sm(app.css L59-66 + L79: 22 高 · 内边距 0 8 · 圆角 6 · callout · 描边 + 白底 + shadow-sm;图标 12 与文字间距 6)
              Row() {
                Row({ space: 6 }) {
                  LucideIcon({ name: 'plus', side: 12, color: this.tc(Th.c.label) })
                  Text(this.T('setupAdd'))
                    .fontSize(Metrics.fontCallout)
                    .lineHeight(Metrics.calloutLH)
                    .fontColor(this.tc(Th.c.label))
                }
                .height(Metrics.controlHSm)
                .padding({ left: 8, right: 8 })
                .borderRadius(Metrics.radiusSm)
                .backgroundColor(this.tc(Th.c.bgElevated))
                .border({ width: 1, color: this.tc(Th.c.stroke) })
                .shadow({ radius: Th.shadow('sm').radius, color: this.tc(Th.shadow('sm').color), offsetX: 0, offsetY: Th.shadow('sm').offsetY, type: ShadowType.BLUR })
                .id('pv-add')
                .onClick(() => {
                  // Windows App.tsx L104 setProviderAdding:开始添加 = 清掉上一次保存的那一句
                  this.providerAdding = true
                  this.pvMsg = ''
                  // 表单画在按钮下面:等它挂上(下一帧)再滚进视野 —— 服务商列表长的时候露出来的只有几像素, 用户以为点了没反应
                  setTimeout(() => { this.revealProviderForm() }, 120)
                })
              }
              .width('100%')
              .padding({ left: 2, right: 2 })
            }

            if (this.pvMsg !== '') {
              this.note({ text: this.pvMsg, warn: false })
            }
          }

          if (this.tab === 'about') {
            // ---- 关于(Windows L213-232): 组「应用」: 版本 + 检查更新; 组「开源许可」: Inter OFL / Lucide ISC 折叠 + licenseNote ----
            this.groupTitle({ title: this.L('set.groupAbout') })
            Column({ space: 0 }) {
              Row({ space: 12 }) {
                Text(this.L('set.aboutVersion')).fontSize(Metrics.fontBody).lineHeight(Metrics.bodyLH).fontColor(this.tc(Th.c.label)).layoutWeight(1)
                Text('v' + this.appVersion).fontSize(Metrics.fontBody).lineHeight(Metrics.bodyLH).fontColor(this.tc(Th.c.label2))
              }
              .width('100%').height(36).padding({ left: 12, right: 12 }).alignItems(VerticalAlign.Center)
              // FIX-31: .settings-actions(L98)= gap 8 / padding 8 12; 钮 = .btn.sm 22 高(Windows [306,172,76,22])
              Row({ space: 8 }) {
                this.smBtn({ label: this.checking ? this.L('set.checking') : this.L('set.checkUpdates'), primary: false, enabled: !this.checking, tap: (): void => { this.requestUpdateCheck() } })
              }
              .width('100%').padding({ left: 12, right: 12, top: 8, bottom: 8 }).justifyContent(FlexAlign.Start)
            }
            .width('100%')
            .padding({ top: 4, bottom: 4 })
            .backgroundColor(this.tc(Th.c.bgGroupedCell))
            .borderRadius(Metrics.radiusCard)
            .shadow({ radius: Th.shadow('sm').radius, color: this.tc(Th.shadow('sm').color), offsetX: 0, offsetY: Th.shadow('sm').offsetY, type: ShadowType.BLUR })   // FIX-41 B.2: Windows .settings-cell = shadow-sm(panels.css L88)

            this.groupTitle({ title: this.L('set.licenses') })
            Column({ space: 0 }) {
              // FIX-31: .license(panels.css L115-119)= padding 6 12, summary 13/16 文字行(Windows 折叠态 [306,281,548,16]); pre 上方 margin 8 / 最大高 220 / 代码字体
              Column({ space: 8 }) {
                Row({ space: 7 }) {   // FIX-36: 306 + 8 + 7 = 321 文字起点(Windows <summary>) {
                  this.licMarker(this.licOpen === 'inter')   // FIX-32: 浏览器 <summary> 默认实心小三角, 展开转 90°
                  Text(this.L('set.licenseInter')).fontSize(Metrics.fontBody).lineHeight(Metrics.bodyLH).fontColor(this.tc(Th.c.label))
                  Blank()
                }
                .width('100%').height(Metrics.bodyLH).alignItems(VerticalAlign.Center)
                .onClick(() => this.toggleLicense('inter'))
                if (this.licOpen === 'inter') {
                  Text(this.locale === 'en'
                    ? 'Inter is licensed under the SIL Open Font License, Version 1.1. The font may be used, studied, modified and redistributed freely as long as it is not sold by itself. The fonts and derivatives, however, cannot be released under any other type of license. The requirement for fonts to remain under this license does not apply to any document created using the fonts.'
                    : 'Inter 依 SIL Open Font License 1.1 授权。字体可自由使用、研究、修改与再分发,但不得单独出售;字体及其衍生作品必须继续以同一许可证发布。此限制不适用于使用该字体创作的文档。')
                    .fontSize(Metrics.fontFootnote).lineHeight(Metrics.footnoteLH * 1.4).fontColor(this.tc(Th.c.label2))
                    .width('100%').padding(10).backgroundColor(this.tc(Th.c.fillSecondary)).borderRadius(Metrics.radiusSm)
                }
              }
              .width('100%').padding({ left: 12, right: 12, top: 6, bottom: 6 })
              Divider().strokeWidth(1).color(this.tc(Th.c.hairline)).margin({ left: 12, top: 1, bottom: -2 })
              Column({ space: 8 }) {
                Row({ space: 7 }) {   // FIX-36: 306 + 8 + 7 = 321 文字起点(Windows <summary>) {
                  this.licMarker(this.licOpen === 'lucide')
                  Text(this.L('set.licenseLucide')).fontSize(Metrics.fontBody).lineHeight(Metrics.bodyLH).fontColor(this.tc(Th.c.label))
                  Blank()
                }
                .width('100%').height(Metrics.bodyLH).alignItems(VerticalAlign.Center)
                .onClick(() => this.toggleLicense('lucide'))
                if (this.licOpen === 'lucide') {
                  Text(this.locale === 'en'
                    ? 'Lucide is licensed under the ISC License. Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies. THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE.'
                    : 'Lucide 依 ISC License 授权。特此授予任何人免费使用、复制、修改和/或分发本软件的许可,前提是保留版权声明与本许可声明。本软件按「原样」提供,作者不承担任何担保责任。')
                    .fontSize(Metrics.fontFootnote).lineHeight(Metrics.footnoteLH * 1.4).fontColor(this.tc(Th.c.label2))
                    .width('100%').padding(10).backgroundColor(this.tc(Th.c.fillSecondary)).borderRadius(Metrics.radiusSm)
                }
              }
              .width('100%').padding({ left: 12, right: 12, top: 6, bottom: 6 })
            }
            .width('100%')
            .backgroundColor(this.tc(Th.c.bgGroupedCell))
            .borderRadius(Metrics.radiusCard)
            .shadow({ radius: Th.shadow('sm').radius, color: this.tc(Th.shadow('sm').color), offsetX: 0, offsetY: Th.shadow('sm').offsetY, type: ShadowType.BLUR })   // FIX-41 B.2: Windows .settings-cell = shadow-sm(panels.css L88)

            this.note({ text: this.L('set.licenseNote'), warn: false })
          }

        }
        .width('100%')
        .padding(14)
        .alignItems(HorizontalAlign.Start)
        .id('p-settings-' + this.tab)   // O3-13 parity: 当前设置页
        // POL1b(Windows .settings-panel height auto):把「页头 + 内容」的实高报给 Index 的 sheetH();切页签 / 语言切换后内容变了会再报。
        //   update 周期里 Area 可能是 NaN → 守卫;滚动的子节点不受滚动区高度约束,这里量到的就是内容自然高(含四周 14 内边距)。
        .onAreaChange((_o: Area, n: Area): void => {
          const h = Number(n.height)
          if (Number.isFinite(h) && h > 0) {
            AppStorage.setOrCreate('settingsInnerH', SHEET_HEAD_H + Math.round(h))
          }
        })
      }
      .width('100%')
      .layoutWeight(1)
      .align(Alignment.Top)
      .scrollBar(BarState.Off)
      .id('p-settings-scroll')   // 点「添加模型服务」之后量滚动区的位置用(revealProviderForm)
      .edgeEffect(EdgeEffect.Spring)
      .backgroundColor(this.tc(Th.c.bgGrouped))
    }
    .width('100%')
    .height('100%')
    .onKeyEvent((e: KeyEvent): boolean => { return this.panelKey(e) })
  }
}
