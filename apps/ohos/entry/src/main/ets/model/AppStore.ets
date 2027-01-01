/**
 * 鍏ㄥ眬鍗曚緥涓灑:閰嶇疆(preferences 鎸佷箙鍖?+ ApiClient/SseClient 鐢熷懡鍛ㄦ湡 + 浜嬩欢鍒嗗彂
 * 椤甸潰閫氳繃 AppUtil 璁㈤槄鍥炶皟鍒锋柊(AppStorage 椹卞姩 @State)
 * #19:approval.required 鈫?notificationManager 鏈湴閫氱煡(鐐瑰嚮鎷夎捣浼氳瘽椤?
 */
import { preferences } from '@kit.ArkData'
import { Th } from '../theme/Theme'
import { Context, Want, wantAgent } from '@kit.AbilityKit'
import { ApiClient, ApiLike, ApiError, toApiError } from '../net/ApiClient'
import { SseClient, SseFrame } from '../net/SseClient'
import { DemoRuntime, DemoEnvelope, demoState } from './DemoRuntime'
import { toRunEvent, reduce } from '../core/Reducer'
import { ChatState, newChatState, StateObj, RawEvent, RunEvent } from '../model/Types'
import { SessionDetail, SessionMessage, SessionInfo } from '../model/Types'
import { StreamItem, FailureEntry } from '../model/StreamItems'
import { WaitState, QUEUE_FALLBACK_MS, closeThinking, reduceWait, waitAction } from '../model/RunFeedback'
import { appendFailure, FailureIncoming } from '../model/Failures'
import { guardState, guardSessionsResp } from '../model/Guards'
import { normalizeBaseUrl } from '../model/UrlNorm'
import { notifyPlan, shouldNotify } from '../model/Notify'
import { otherSessionNotice, OtherSessionNotice, approvalTool } from './SessionNotice'
import { RenameLedger, RenameLedgerDeps, RenameOutcome, RenameBody } from './RenameDefer'
import { toast } from '../components/Toast'
import { i18n } from '@kit.LocalizationKit'
import { t, pickLocale, Locale } from '../model/I18n'
import { hilog } from '@kit.PerformanceAnalysisKit'
import { notificationManager } from '@kit.NotificationKit'
import { normTheme } from './SettingsBiz'
import { newLocalSessionId } from './SessionList'

export interface StoreListener {
  onChatState: (st: ChatState) => void
  onServerState: (st: StateObj | null) => void
  onSseStatus: (connected: boolean, msg: string) => void
}

const PREF_FILE = 'hmh_store'
const KEY_BASE = 'baseUrl'
const KEY_TOKEN = 'token'
const KEY_LOCALE = 'locale'
const KEY_PINNED = 'pinned'
const KEY_COLLAPSED = 'collapsedGroups'
// v6.1: 首启智能检测持久化
const KEY_LOCAL_SEEN = 'localKernelSeen'
const KEY_WIZARD_DONE = 'wizardDone'
// HIG B-4: reduce-motion in-app toggle (no system-level equivalent on OHOS)
const KEY_REDUCE_MOTION = 'reduceMotion'
const KEY_ENTER_SENDS = 'enterSends'   // O3-8: Windows localStorage 'hmh.enterSends'('send'|'newline'), 默认 send
const KEY_REDUCE_TRANSPARENCY = 'reduceTransparency'   // O2-e: 与 reduceMotion 对称持久化
// v7 O3-1 (对照表 A1): 窗口记忆 = 上次关闭时的矩形 {x,y,w,h}(JSON), Windows 基准 windowStateFile 同语义
const KEY_WIN_RECT = 'winRect'

/** FIX-6: http://192.168.161.1:7788/ → 192.168.161.1:7788(Windows 写死 127.0.0.1; 本平台连远程内核, 平台差异 D-11) */
export function hostAddrOf(baseUrl: string): string {
  const m = baseUrl.match(/^[a-z]+:\/\/([^/?#]+)/i)
  if (m !== null && m.length > 1) {
    return m[1]
  }
  return ''
}

export class AppStore {
  private static instance: AppStore | null = null

  baseUrl: string = ''
  token: string = ''
  locale: string = 'zh'
  /** O3-12 K: 用户在设置里显式选过语言(prefs 有 KEY_LOCALE)→ 不再跟随系统语言; 否则跟随(zh* → zh) */
  localeExplicit: boolean = false
  theme: string = 'system'
  // v6.1: 首启智能检测状态(localKernelSeen=本机内核见过/装过;wizardDone=向导走过一遍)
  localKernelSeen: boolean = false
  wizardDone: boolean = false
  // HIG B-4: reduce-motion in-app toggle
  reduceMotion: boolean = false
  /** O3-12 J: 系统级「减弱动效」(accessibility.isAnimationReduceEnabledSync); 应用开关显式偏好优先 */
  sysReduceMotion: boolean = false
  enterSends: boolean = true
  pinned: Set<string> = new Set<string>()
  collapsedGroups: Set<string> = new Set<string>()
  chat: ChatState = newChatState('')
  /** LOC-F3b(Windows queueFallback): 排队兜底定时器; -1 = 没在计时 */
  private queueFallback: number = -1
  serverState: StateObj | null = null
  /** FIX-23: 应用级「上一次运行结果」('completed' / 'failed' / '') —— Windows App.tsx runStatus 在 run.completed(L251)/
   *  run.failed(L264) 置位后一直保持, 只在 openSession / newSession(startSse)/ interrupt 清空; 全局流上收到即置, 不分当前会话。 */
  lastRunResult: string = ''
  sseConnected: boolean = false
  /** LOC-F1: 最近一次退出演示时的 demoRev; startSse 进真实分支时消费一次(补 hostState 下降沿)后清零 */
  exitDemoRev: number = 0
  sseMessage: string = ''
  private prefs: preferences.Preferences | null = null
  private sse: SseClient | null = null
  private listeners: StoreListener[] = []
  private seq: number = 0
  private lastNotify: Map<number, number> = new Map<number, number>()
  /** LOC-F3x(Windows App.tsx L176 pendingApprovals): 各会话留着的审批卡 —— 别的会话在等批准时、当前会话自己的审批来时都归一份进来;
   *  打开那个会话时接在历史后面(startSse → appendParked);那个会话的运行结束、卡被批准或拒绝时清掉。键 = 会话 id */
  private parked: Map<string, ChatState> = new Map<string, ChatState>()
  /** LOC-F3x 调试钩子用: --ps hmhApprovalOnce 1 时, 那一次注入已经做过 */
  private dbgApprovalDone: boolean = false
  /** LOC-F3v / LOC-F3v2(Windows App.tsx L191-193 createBridgeRenameLedger): 改名的账本 —— 覆盖表、待补存与每个线程的第一个回合;
   *  runtime 里还没有的会话改名会 404, 新名字先留在界面上, 对上了内核的记录再按记录号补存(懒建: 第一次用到时才把接口接上) */
  private renameLedgerBox: RenameLedger | null = null
  /** LOC-3 缺陷 4b: 通知开关被系统关闭(publish 1600004)后, 回前台只请求一次开启 */
  private notifySwitchOff: boolean = false
  private notifyAsked: boolean = false
  /** FIX-14: 演示模式内存开关(不落盘 → 用户保存的真实地址 / 令牌不被覆盖); baseUrl 为空也视为演示 */
  private demoActive: boolean = false
  private demo: DemoRuntime | null = null

  static get(): AppStore {
    if (AppStore.instance === null) {
      AppStore.instance = new AppStore()
    }
    return AppStore.instance
  }

  setListener(l: StoreListener): void {
    const i = this.listeners.indexOf(l)
    if (i < 0) {
      this.listeners.push(l)
    }
  }

  removeListener(l: StoreListener): void {
    const i = this.listeners.indexOf(l)
    if (i >= 0) {
      this.listeners.splice(i, 1)
    }
  }

  async initPrefs(context: Context): Promise<void> {
    this.prefs = await preferences.getPreferences(context, PREF_FILE)
    this.baseUrl = await this.prefs.get(KEY_BASE, '') as string
    this.token = await this.prefs.get(KEY_TOKEN, '') as string
    // O3-12 K: 默认跟随系统语言(zh* → zh), 设置里选过则持久化覆盖(Windows getLocale: navigator.language / localStorage 'hmh.locale')
    this.localeExplicit = await this.prefs.has(KEY_LOCALE)
    this.locale = this.localeExplicit ? (await this.prefs.get(KEY_LOCALE, 'zh') as string) : pickLocale(sysLang())
    AppStorage.setOrCreate('locale', this.locale)
    const themeRaw = await this.prefs.get('theme', 'system') as string   // O3-8: 归一非法值(分段控件曾误写中文标签)
    this.theme = normTheme(themeRaw)
    if (themeRaw !== this.theme) { await this.prefs.put('theme', this.theme); await this.prefs.flush() }
    Th.apply(this.theme)
    // v7 O3-2 B5: 演示模式(未配置服务)→ 工具栏「演示模式」胶囊(Windows demoMode = state.mode==='fake'; 本平台以 baseUrl 空为准)
    AppStorage.setOrCreate('demoMode', this.isDemo())
    this.pinned = this.parseSet(await this.prefs.get(KEY_PINNED, '[]') as string)
    this.collapsedGroups = this.parseSet(await this.prefs.get(KEY_COLLAPSED, '[]') as string)
    this.localKernelSeen = (await this.prefs.get(KEY_LOCAL_SEEN, false)) as boolean
    this.wizardDone = (await this.prefs.get(KEY_WIZARD_DONE, false)) as boolean
    this.reduceMotion = (await this.prefs.get(KEY_REDUCE_MOTION, false)) as boolean
    // O3-12 J: Windows 双路 = 系统设置(prefers-reduced-motion) + 应用开关; 本平台读 accessibility.isAnimationReduceEnabledSync
    this.sysReduceMotion = sysReduceMotion()
    Th.setReduceMotion(this.reduceMotion || this.sysReduceMotion)
    this.enterSends = (await this.prefs.get(KEY_ENTER_SENDS, 'send')) !== 'newline'
    AppStorage.setOrCreate('enterSends', this.enterSends)
    // O2-e: 减少透明度启动恢复(原只存 AppStorage, 重启丢失; Th.glass() 消费)
    Th.setReduceTransparency((await this.prefs.get(KEY_REDUCE_TRANSPARENCY, false)) as boolean)
    AppStorage.setOrCreate('reduceTransparency', Th.reduceTransparency)
  }

  /** v7 O3-1 A1: 读窗口记忆(无/损坏 → null); EntryAbility 在 prefs 就绪后调用 */
  async loadWinRect(): Promise<number[] | null> {
    if (this.prefs === null) {
      return null
    }
    const raw = await this.prefs.get(KEY_WIN_RECT, '') as string
    if (raw === '') {
      return null
    }
    try {
      const o = JSON.parse(raw) as Record<string, number>
      const x: number = o['x']; const y: number = o['y']; const w: number = o['w']; const h: number = o['h']
      if (typeof x === 'number' && typeof y === 'number' && typeof w === 'number' && typeof h === 'number' && w >= 320 && h >= 320) {
        return [x, y, w, h]
      }
    } catch (e) {
      // 损坏的记忆当没有
    }
    return null
  }

  /** v7 O3-1 A1: 存窗口记忆(Windows 基准 win.on('close') → saveBounds; 这里矩形变化去抖 + 销毁时各存一次) */
  async saveWinRect(x: number, y: number, w: number, h: number): Promise<void> {
    if (this.prefs === null) {
      return
    }
    await this.prefs.put(KEY_WIN_RECT, JSON.stringify({ x: x, y: y, w: w, h: h }))
    await this.prefs.flush()
  }

  /** v6.1: 记住"见过本机内核"(本地共享连成或向导装过) */
  async markLocalKernelSeen(): Promise<void> {
    this.localKernelSeen = true
    if (this.prefs !== null) {
      await this.prefs.put(KEY_LOCAL_SEEN, true)
      await this.prefs.flush()
    }
  }

  /** v6.1: 向导完成标记(选择持久;设置页"重新配置"可清除重入) */
  async markWizardDone(): Promise<void> {
    this.wizardDone = true
    if (this.prefs !== null) {
      await this.prefs.put(KEY_WIZARD_DONE, true)
      await this.prefs.flush()
    }
  }

  /** v6.1: 设置页"重新配置"→清向导标记(下次启动重新探测/弹向导);
   * 不清 baseUrl(用户可能只想重看指引) */
  async resetWizard(): Promise<void> {
    this.wizardDone = false
    if (this.prefs !== null) {
      await this.prefs.put(KEY_WIZARD_DONE, false)
      await this.prefs.flush()
    }
  }

  private parseSet(raw: string): Set<string> {
    try {
      const arr = JSON.parse(raw) as string[]
      return new Set<string>(arr)
    } catch (e) {
      return new Set<string>()
    }
  }

  private async persistSet(key: string, s: Set<string>): Promise<void> {
    if (this.prefs !== null) {
      await this.prefs.put(key, JSON.stringify(Array.from(s)))
      await this.prefs.flush()
    }
  }

  async savePinned(s: Set<string>): Promise<void> {
    this.pinned = s
    await this.persistSet(KEY_PINNED, s)
  }

  async saveCollapsed(s: Set<string>): Promise<void> {
    this.collapsedGroups = s
    await this.persistSet(KEY_COLLAPSED, s)
  }

  async saveLocale(l: string): Promise<void> {
    this.locale = l
    this.localeExplicit = true
    AppStorage.setOrCreate('locale', l)
    if (this.prefs !== null) {
      await this.prefs.put(KEY_LOCALE, l)
      await this.prefs.flush()
    }
    AppStorage.setOrCreate('localeRev', (AppStorage.get<number>('localeRev') ?? 0) + 1)
  }

  async saveTheme(th: string): Promise<void> {
    this.theme = normTheme(th)   // O3-8: 只接受合法值(分段控件曾误写中文标签)
    if (this.prefs !== null) {
      await this.prefs.put('theme', this.theme)
      await this.prefs.flush()
    }
    Th.apply(this.theme)
  }

  /** HIG B-4: reduce-motion toggle persist + apply instantly */
  async saveReduceMotion(on: boolean): Promise<void> {
    this.reduceMotion = on
    if (this.prefs !== null) {
      await this.prefs.put(KEY_REDUCE_MOTION, on)
      await this.prefs.flush()
    }
    Th.setReduceMotion(on || this.sysReduceMotion)
  }

/** O3-12 K: 系统语言变化(EntryAbility.onConfigurationUpdate)→ 仅无显式偏好时跟随 */
  onSystemLanguage(lang: string): void {
    if (this.localeExplicit) {
      console.info('hmh locale: explicit pref kept, ignore system language ' + lang)
      return
    }
    const l = pickLocale(lang)
    if (l === this.locale) {
      return
    }
    console.info('hmh locale: follow system language ' + lang + ' -> ' + l)
    this.locale = l
    AppStorage.setOrCreate('locale', l)
    AppStorage.setOrCreate('localeRev', (AppStorage.get<number>('localeRev') ?? 0) + 1)
  }

  /** O3-12 J: 系统减弱动效变化回调(EntryAbility 注册 accessibility.onAnimationReduceStateChange) */
  applySysReduceMotion(on: boolean): void {
    this.sysReduceMotion = on
    Th.setReduceMotion(this.reduceMotion || on)
    AppStorage.setOrCreate('sysReduceMotion', on)
  }

  /** O2-e: reduce-transparency persist + apply instantly(蓝本 §3 材质阶梯第 2 级) */
  /** O3-8: Enter 键行为持久化(Windows setEnterBehavior: localStorage 'hmh.enterSends' = 'send'|'newline'); Composer 经 AppStorage 读 */
  async saveEnterSends(sends: boolean): Promise<void> {
    this.enterSends = sends
    if (this.prefs !== null) {
      await this.prefs.put(KEY_ENTER_SENDS, sends ? 'send' : 'newline')
      await this.prefs.flush()
    }
    AppStorage.setOrCreate('enterSends', sends)
  }

  async saveReduceTransparency(on: boolean): Promise<void> {
    if (this.prefs !== null) {
      await this.prefs.put(KEY_REDUCE_TRANSPARENCY, on)
      await this.prefs.flush()
    }
    AppStorage.setOrCreate('reduceTransparency', on)
    Th.setReduceTransparency(on)
  }

  async saveConfig(baseUrl: string, token: string): Promise<void> {
    this.baseUrl = normalizeBaseUrl(baseUrl)
    this.token = token.trim()
    this.exitDemo()   // FIX-14: 保存真实地址 = 退出演示(内存开关复位, 保存后重连真实内核)
    AppStorage.setOrCreate('demoMode', this.isDemo())   // v7 O3-2 B5
    if (this.prefs !== null) {
      await this.prefs.put(KEY_BASE, this.baseUrl)
      await this.prefs.put(KEY_TOKEN, this.token)
      await this.prefs.flush()
    }
  }

  /** FIX-14: 演示模式判定 = 内存开关(向导「先体验」) 或 未配置服务; 两端统一走这一个出口 */
  isDemo(): boolean {
    return this.demoActive || this.baseUrl === ''
  }

  /** LOC-F1: 用户主动选了演示(向导「先体验」/ 设置页演示入口 / 取证通道 --ps hmhDemo 1)—— 只看内存开关。
   *  与 isDemo() 的区别: 全新安装(未配置)isDemo() 也为 true, 但那不是「选了演示」, 首启必须自动进向导。 */
  isDemoByChoice(): boolean {
    return this.demoActive
  }

  /** FIX-14: 进演示模式 —— 只置内存开关, 不写 prefs(baseUrl / token 原样保留), 发布 demoMode 后重连「假宿主」 */
  enterDemo(): void {
    if (this.demoActive) {
      return
    }
    this.demoActive = true
    AppStorage.setOrCreate('demoMode', true)
    AppStorage.setOrCreate('demoRev', (AppStorage.get<number>('demoRev') ?? 0) + 1)   // 侧栏 / 检查器重拉假数据
    this.startSse('')
  }

  /** FIX-14: 退演示模式 —— 释放假运行时(清定时器), 内存开关复位; 不动 prefs
   *  LOC-F1: 退出演示 = 切换到真实内核。清掉演示态残留的 serverState(否则检查器「模式 fake / 会话数 3」一直挂到下一帧 state 才换),
   *  并发 demoRev 让订阅演示态的组件(侧栏会话 + 工作区)立刻按真实宿主重拉 —— 与 enterDemo 对称(此前只有进演示发, 退不发)。 */
  exitDemo(): void {
    if (this.demo !== null) {
      this.demo.dispose()
      this.demo = null
    }
    this.demoActive = false
    AppStorage.setOrCreate('demoMode', this.isDemo())   // LOC-F1: 与 enterDemo / saveConfig 对称发布(检查器模式行依赖)
    this.serverState = null
    this.notifyServer()
    const rev = (AppStorage.get<number>('demoRev') ?? 0) + 1
    AppStorage.setOrCreate('demoRev', rev)
    this.exitDemoRev = rev   // startSse 真实分支据此补一次 hostState 下降沿(见 startSse)
  }

  /** FIX-14: 唯一的请求出口。演示模式返回假运行时(与 ApiClient 同签名, 形状照 Windows fake-host.cjs),
   *  真实模式代码路径零改动。 */
  api(): ApiLike {
    if (this.isDemo()) {
      return this.demoRt()
    }
    return new ApiClient(this.baseUrl, this.token)
  }

  private demoRt(): DemoRuntime {
    if (this.demo === null) {
      const rt = new DemoRuntime()
      rt.onEmit = (env: DemoEnvelope): void => {
        this.feedDemoFrame(env)
      }
      this.demo = rt
    }
    return this.demo
  }

  /** FIX-14: 演示链事件 → 与内核 SSE 推送完全相同的 handleFrame 路径(Reducer / items / 审批卡 / 通知均为正式代码) */
  feedDemoFrame(env: DemoEnvelope): void {
    const f: SseFrame = { id: String(env.seq), event: 'hmh', data: JSON.stringify(env) }
    this.handleFrame(f, this.chat.sessionId)
    // 演示链每发一帧刷新一次 /api_state 视图(busySessions / approvalPending): 工具栏与检查器同源
    const rt = this.demo
    if (rt !== null) {
      const busy: string[] = rt.busy ? [env.sessionId] : []
      const st = guardState(demoState(rt.chatProvider, busy, rt.pending !== null))
      if (st !== null) {
        this.adoptServerState(st)
      }
    }
  }

  /** 新建会话(Windows App.tsx newSession 的本地那一半, 同步):id = 本地占位 'web-<now36>';开它的流(新的空会话状态);发 openSession
   *  信号(Index 收到后把它设为当前会话、收起窄窗抽屉)。返回这个 id。「新建会话」钮 / Ctrl+N 与「空状态下直接发送」(POL1d)都走这里 ——
   *  同一个 id、同一份会话状态(两处各造各的 id 会错开: 发出去的会话与界面上选中的不是同一个)。 */
  openLocalSession(): string {
    const id = newLocalSessionId(Date.now())
    this.startSse(id)
    AppStorage.setOrCreate('openSessionReq', id)
    AppStorage.setOrCreate('openSessionRev', (AppStorage.get<number>('openSessionRev') ?? 0) + 1)
    return id
  }

  /** 重连全局事件流时接着当前打开的会话(Windows 的向导 / 内核设置保存后都不动当前会话):有活动会话 → 用它的 id 重开
   *  (空流广播后回放历史),侧栏选中与主区保持一致;没有 → 空流。此前向导两处与设置页 reconnectNow 都写死 startSse(''),
   *  一重连主区就变成空会话、侧栏却还高亮着原会话(2027-01-01 真机:设置 → 重新配置 → 开始使用 之后)。启动引导(Bootstrap)
   *  那时没有活动会话,仍直接 startSse('')。 */
  resumeActive(): void {
    const id = AppStorage.get<string>('activeSessionId') ?? ''
    this.startSse(id)
  }

  /** SSE 璁㈤槄(骞傜瓑:鍏堝叧鏃у啀寮€鏂? */
  startSse(sessionId: string): void {
    this.stopSse()
    this.lastRunResult = ''   // FIX-23: Windows openSession(L520)/ newSession(L554) 清空 runStatus
    this.chat = newChatState(sessionId)
    this.appendParked(sessionId)   // LOC-F3x(Windows openSession L622): 那个会话留着的审批卡接在后面(历史回放把非 h- 的条目接在历史之后, 所以卡排在历史后面)
    this.cancelQueueFallback()   // LOC-F3b(Windows leaveSession): 上一个会话的等待占位 / 排队标记不带过来
    // FIX-24 ②: 换会话 = 立即把空流广播给视图(Windows openSession L518 / newSession L552 setItems([]) 同步生效)。
    //   此前只有 SSE 帧到来才 notifyChat → 演示态新建会话后 WorkspacePane 仍持上一会话的 chat 对象(流区残留 4 条)。
    //   先清空再回放, 与 Windows setItems([]) → sessionPreview 同序。
    this.notifyChat()
    // v7 O3-10 E12: 打开会话回放历史(最后 40 条; Windows App.tsx L534-542 sessionPreview); 演示模式经 api() 吃假数据
    if (sessionId !== '' && (this.baseUrl !== '' || this.isDemo())) {
      this.replayHistory(sessionId)
    }
    if (this.isDemo()) {
      // FIX-14: 演示模式 = 本地假宿主已连接(Windows tooltip「已连接 · runtime fake-0.0.0 · 127.0.0.1:50171」), 不开 SSE
      const rt = this.demoRt()
      rt.onEmit = (env: DemoEnvelope): void => {
        this.feedDemoFrame(env)
      }
      this.notifySse(true, '')
      AppStorage.setOrCreate('hostAddr', '127.0.0.1:50171')
      const st0 = guardState(demoState(rt.chatProvider, [], rt.pending !== null))
      if (st0 !== null) {
        this.adoptServerState(st0)
      }
      return
    }
    // LOC-F1(Windows App.tsx L342-344 useEffect([hostState]) ready 即重拉会话 / 工作区 / Provider):
    //   演示态 → 真实内核:hostState 在演示时已是 ready, 同值重写不触发侧栏 @Watch → 侧栏停留在演示会话。
    //   先发下降沿 off, onOpen 再发 ready → 侧栏拿到真实的上升沿重拉。只在「刚离开演示态」时发(用 demoRev 记离开时刻),
    //   普通已连接态重开 SSE(openSession)仍是 ready→ready 同值, 圆点不闪、不多拉。
    if (this.exitDemoRev > 0) {
      this.exitDemoRev = 0
      this.notifySse(false, '')
    }
    const sse = new SseClient(this.baseUrl + '/api/events', this.token, {
      onFrame: (f: SseFrame) => {
        this.handleFrame(f, sessionId)
      },
      onError: (msg: string) => {
        this.notifySse(false, msg)
      },
      onOpen: () => {
        this.notifySse(true, '')
        this.injectDebugApproval(sessionId)
      }
    })
    this.sse = sse
    sse.start()
  }

  /** v7 O3-10 E5: SSE 帧处理(信封 → RunEvent → reduce → 广播)。 */
  private handleFrame(f: SseFrame, sessionId: string): void {
    this.seq++
    let data: Record<string, Object> = {}
    try {
      data = JSON.parse(f.data) as Record<string, Object>
    } catch (e) {
      console.info('hmh diag: parse fail ev=' + f.event + ' len=' + f.data.length + ' :' + JSON.stringify(e).slice(0, 120))
      return
    }
    const raw: RawEvent = { id: f.id, event: f.event, data: data }
    this.noteRenameRun(f.event, data)   // LOC-F3v2: 每个线程的第一个回合记进改名的账本(要在归约丢掉别的会话的帧之前记, 别的会话的运行也记)
    // LOC-F3u(Windows App.tsx L297-303 + electron/main/index.ts notifyEvent): 别的会话在等批准 → 带「查看」的提示条(没打开会话时也一样);
    //   打开着一个会话时别的会话的帧会在 toRunEvent 里被整个丢掉(FIX-17 ②), 它的审批等待 / 运行结束的系统通知要先在这里发出去
    const other = otherSessionNotice(raw, sessionId)
    if (other !== null) {
      if (other.kind === 'approval.required') {
        this.toastOtherApproval(other)
      }
      // LOC-F3x(Windows App.tsx L291-292): 审批帧(来的、已决定的)归进那个会话自己留着的归约状态, 打开它时接在历史后面;那个会话运行结束 → 清掉
      if (other.kind === 'approval.required' || other.kind === 'approval.done') {
        const evOther = toRunEvent(raw, other.sessionId, this.seq)
        if (evOther !== null) {
          this.parkFrame(evOther)
        }
      } else {
        this.parked.delete(other.sessionId)
      }
      if (sessionId !== '') {
        if (other.kind !== 'approval.done') {
          this.publishNotify(other.kind, other.kind === 'approval.required' ? other.tool : '', other.sessionId).catch((_e: object): void => {})
        }
        return
      }
    }
    const ev = toRunEvent(raw, sessionId, this.seq)
    if (ev !== null) {
      if (ev.kind === 'state') {
        this.serverState = guardState(data)
        console.info('hmh state frame: guarded=' + (this.serverState !== null ? 'ok ver=' + this.serverState.daemonVersion : 'NULL') + ' ev=' + f.event)
        if (this.serverState !== null) {
          this.notifyServer()
        }
      }
      this.chat = reduce(this.chat, ev)
      // LOC-F3x: 当前会话的审批帧也留一份(切走再切回还在);运行结束 → 清掉(Windows L325 / L342)。别的会话的(含没打开会话时)在上面归过 / 清过, 这里不动
      if (other === null) {
        if (ev.kind === 'approval.required' || ev.kind === 'approval.done') {
          this.parkFrame(ev)
        } else if (ev.kind === 'run.completed' || ev.kind === 'run.failed') {
          this.parked.delete(ev.sessionId)
        }
      }
      // LOC-F3b(Windows App.tsx L252 / L213-220 / L221-225): 本窗口那条真正开始了、或第一段内容到了 → 排队兜底撤掉;
      // 运行结束之后还在排队(等前一个运行让位)→ 重新计时, 再过 QUEUE_FALLBACK_MS 没开始就撤
      if (this.chat.wait === null || (ev.kind === 'run.started' && ev.inView)) {
        this.cancelQueueFallback()
      } else if (this.chat.wait.queued && (ev.kind === 'run.completed' || ev.kind === 'run.failed') && ev.inView) {
        this.armQueueFallback()
      }
      this.notifyChat()
      // #19 + O3-12 A14: 审批必弹; 任务完成/失败仅应用不在前台时弹(Windows notifyEvent L148-155 同构)
      // FIX-23: 应用级上一次运行结果(Windows L251/L264 setRunStatus); 不分会话, 保持到切换/新建/中断
      if (ev.kind === 'run.completed') {
        this.lastRunResult = 'completed'
      } else if (ev.kind === 'run.failed') {
        this.lastRunResult = 'failed'
      }
      // LOC-F3u: 审批通知的正文带工具名(Windows notifyEvent: p.tool ?? '操作'; 信封的键是 tool、不在 name 里);完成 / 失败的正文带帧自己的会话号
      if (ev.kind === 'approval.required' || ev.kind === 'run.completed' || ev.kind === 'run.failed') {
        const sid = ev.kind === 'approval.required' ? '' : ev.sessionId
        this.publishNotify(ev.kind, ev.kind === 'approval.required' ? approvalTool(data) : '', sid).catch((_e: object): void => {})
      }
    }
  }

  /** LOC-F3u(Windows App.tsx L297-303): 别的会话在等批准 —— warning 提示条「需要批准:<工具>」带「查看」钮, 默认 4 秒;
   *  点钮 → Toast.fireAction 把那个会话的 id 写进信号键 toastOpenSession → Index.onToastOpenSession 切过去 */
  private toastOtherApproval(n: OtherSessionNotice): void {
    toast(t('toast.approval', loc()).replace('{tool}', n.tool), 'warning', 4000, t('toast.viewSession', loc()), 'toastOpenSession', n.sessionId)
  }

  /** LOC-F3x(Windows App.tsx L291-292): 审批帧归进它自己会话留着的归约状态(没有就新开一份);归完没有条目就不留(例: 当前会话的卡刚被批准、清掉之后内核又推来结果帧) */
  private parkFrame(ev: RunEvent): void {
    const st = reduce(this.parked.get(ev.sessionId) ?? newChatState(ev.sessionId), ev)
    if (st.items.length > 0) {
      this.parked.set(ev.sessionId, st)
    } else {
      this.parked.delete(ev.sessionId)
    }
  }

  /** LOC-F3x(Windows openSession L622: [...历史, ...pendingApprovals.get(id)]): 打开一个会话时, 它留着的审批卡接在后面 */
  private appendParked(sessionId: string): void {
    const st = this.parked.get(sessionId)
    if (st !== undefined) {
      this.chat.items = this.chat.items.concat(st.items)
    }
  }


  /** LOC-F3v2(Windows App.tsx L191-193 createBridgeRenameLedger): 改名的账本 —— 取列表 / 改名 / 存上了这三个外部动作在这里接到接口上 */
  private renameLedger(): RenameLedger {
    if (this.renameLedgerBox === null) {
      const deps: RenameLedgerDeps = {
        list: (): Promise<SessionInfo[] | null> => this.renameList(),
        rename: (recordId: string, title: string): Promise<boolean> => this.renameRecord(recordId, title),
        saved: (_threadId: string): void => { this.notifyRename() }
      }
      this.renameLedgerBox = new RenameLedger(deps)
    }
    return this.renameLedgerBox
  }

  /** LOC-F3v2(Windows GET /api/sessions?limit=100): 对账用的内核列表, 按更新时间新的在前(刚建的记录在第一页);没拿到回 null */
  private async renameList(): Promise<SessionInfo[] | null> {
    try {
      const resp = await this.api().getJson<Object>('/api/sessions?limit=100')
      return guardSessionsResp(resp).sessions
    } catch (e) {
      return null
    }
  }

  /** LOC-F3v2: 按记录号改名(补存);存上了回 true, 任何失败(含又是 404)回 false */
  private async renameRecord(recordId: string, title: string): Promise<boolean> {
    const body = new RenameBody()
    body.title = title
    try {
      await this.api().postJson<Object>('/api/sessions/' + encodeURIComponent(recordId) + '/rename', body)
      return true
    } catch (e) {
      return false
    }
  }

  /** LOC-F3v2(Windows App.tsx run.started / run.completed / run.failed 三处交给账本): 每个线程的第一个回合记进账本 —— 不管这个线程有没有待补存的改名。
   *  在归约之前记: core/Reducer.ets 的 toRunEvent 把别的会话的帧整个丢掉(回 null), 所以别的会话的运行只能在这里记。
   *  时刻: hmh 信封用它的 occurredAt(不用客户端时钟);旧事件名的帧(busy / final / error)没有时刻, 用收到那一刻的本机时钟 */
  private noteRenameRun(event: string, data: Record<string, Object>): void {
    const sidObj = data['sessionId']
    const sid = typeof sidObj === 'string' ? sidObj as string : ''
    if (sid === '') { return }
    const atObj = data['occurredAt']
    const when = typeof atObj === 'string' && (atObj as string) !== '' ? atObj as string : new Date().toISOString()
    let started = false
    let ended = false
    let task = ''
    if (event === 'hmh') {
      const k = typeof data['kind'] === 'string' ? data['kind'] as string : ''
      if (k === 'run.started') {
        started = true
        const p = data['payload']
        const po = (p !== undefined && p !== null && typeof p === 'object') ? p as Record<string, Object> : data
        const tObj = po['task']
        task = typeof tObj === 'string' ? tObj as string : ''
      } else if (k === 'run.completed' || k === 'run.failed') {
        ended = true
      }
    } else if (event === 'busy') {
      if (data['busy'] === true) {
        started = true
        const tObj = data['task']
        task = typeof tObj === 'string' ? tObj as string : ''
      }
    } else if (event === 'final' || event === 'error') {
      ended = true
    }
    if (started) { this.renameLedger().runStarted(sid, task, when) }
    if (ended) { this.renameLedger().runEnded(sid, when) }
  }

  /** LOC-F3v / LOC-F3v2(Windows App.tsx commitRename): 发改名请求。发出之前先记进覆盖表(界面上立刻是新名字, renameRev +1);
   *  404(runtime 里还没有这个会话)= 记成待补存、对调用方算存下(cwd 是本地那一行的, 对账要用);别的失败 = 清掉覆盖表(调用方回滚)并带着错回来 */
  renameSession(id: string, title: string, cwd: string): Promise<RenameOutcome> {
    const d = this.renameLedger()
    d.stage(id, title)
    this.notifyRename()
    const body = new RenameBody()
    body.title = title
    return this.api().postJson<Object>('/api/sessions/' + encodeURIComponent(id) + '/rename', body)
      .then((_r: Object): RenameOutcome => {
        d.settle(id)
        this.notifyRename()
        return new RenameOutcome('saved', null)
      })
      .catch((e: object): RenameOutcome => {
        const err = e instanceof ApiError ? e as ApiError : toApiError(e)
        const notFound = err.status === 404
        if (notFound) {
          d.notFound(id, title, cwd)
        } else {
          d.settle(id)
          this.notifyRename()
        }
        return notFound ? new RenameOutcome('notFound', null) : new RenameOutcome('failed', err)
      })
  }

  /** 覆盖表里的名字(没有 → fallback):侧栏的行、占位行、工具栏标题都走它(Windows refreshSessions 的 overlay[s.id] ?? s.title) */
  renameTitle(id: string, fallback: string): string {
    return this.renameLedger().titleOf(id, fallback)
  }

  /** LOC-F3v2(Windows refreshSessions: 列表到了先对账): 会话列表刷新拿到结果之后调 —— 对账, 并给出这一页里要按待补存名字显示的 记录号 → 名字 */
  renameTitlesFor(rows: SessionInfo[]): Map<string, string> {
    return this.renameLedger().titlesFor(rows)
  }

  /** 改名的覆盖表变了 → 侧栏重算标题(renameRev) */
  private notifyRename(): void {
    AppStorage.setOrCreate('renameRev', (AppStorage.get<number>('renameRev') ?? 0) + 1)
  }

  /** v7 O3-10 E5 调试钩子: aa start --ps hmhApproval 1(仅截图用; 正式路径 AppStorage 无此键 → 不注入)。
   *  SSE 连上后对当前会话注入一条假的 approval.required 信封, 走与内核推送完全相同的 handleFrame 路径
   *  (Reducer / items / ApprovalCardV7 均为正式代码, 只有帧是构造的)。
   *  背景: 内核全局 approval=auto 时, 即使 /api/task 带 ask:true, 0.23.60 实测 write_file 直接执行、
   *  不发 approvalReq, 真实触发不可得。注入不发任何 HTTP 请求, 不触碰内核配置。 */
  private injectDebugApproval(sessionId: string): void {
    // LOC-F3u 取证: aa start --ps hmhApproval 1 --ps hmhApprovalOther <会话 id> → 注入的这一条算「别的会话」的(走 handleFrame 里别的会话那条路: 提示条 + 系统通知)
    const other = AppStorage.get<string>('dbgApprovalOther') ?? ''
    if (sessionId === '' || AppStorage.get<boolean>('dbgApproval') !== true) {
      return
    }
    // LOC-F3x 取证: --ps hmhApprovalOnce 1 → 只注入一次(默认每次事件流连上都注入;要看「切过去之后补上的那张卡」就得分得清哪张不是注入的)
    if (AppStorage.get<boolean>('dbgApprovalOnce') === true && this.dbgApprovalDone) {
      return
    }
    this.dbgApprovalDone = true
    const payload: Record<string, Object> = {
      'approvalId': 'dbg-approval-1',
      'tool': 'write_file',
      'argsPreview': '{\n  "path": "G:\\\\hmh-desktop\\\\o310-approval-proof.txt",\n  "content": "hello"\n}',
      'risk': '执行工具 write_file(可能修改文件);批准后 runtime 可立即执行。'
    }
    const env: Record<string, Object> = {
      'schemaVersion': 1,
      'eventId': 'dbg-approval-evt-1',
      'sessionId': other !== '' ? other : sessionId,
      'runId': 'dbg-run-1',
      'seq': 1,
      'occurredAt': new Date().toISOString(),
      'kind': 'approval.required',
      'payload': payload
    }
    const f: SseFrame = { id: '', event: 'hmh', data: JSON.stringify(env) }
    console.info('hmh dbg: inject approval.required for session ' + sessionId)
    this.handleFrame(f, sessionId)
  }

  /** O3-12 A14 取证钩子: aa start --ps hmhRunDone completed|failed [--ps hmhRunDoneTimes 9000,16000](仅日志取证用)。
   *  prefs ready 后按时刻注入 run.completed/failed 信封, 走与内核推送完全相同的 handleFrame 路径; 证据 evidence/ohos/v7/v7-o3-12-notify.hilog.md。 */
  scheduleDebugRunDone(): void {
    const kind = AppStorage.get<string>('dbgRunDone') ?? ''
    if (kind !== 'completed' && kind !== 'failed') {
      return
    }
    // 取侧栏/当前会话 id 作通知正文(无会话时用固定占位, 与真实路径同构)
    const sessionId = AppStorage.get<string>('activeSessionId') ?? ''
    const sid = sessionId !== '' ? sessionId : 'dbg-notify-session'
    const mk = (n: number): SseFrame => {
      const env: Record<string, Object> = {
        'schemaVersion': 1,
        'eventId': 'dbg-run-evt-' + n,
        'sessionId': sid,
        'runId': 'dbg-run-' + n,
        'seq': n,
        'occurredAt': new Date().toISOString(),
        'kind': 'run.' + kind,
        'payload': {} as Record<string, Object>
      }
      const f: SseFrame = { id: '', event: 'hmh', data: JSON.stringify(env) }
      return f
    }
    const times = AppStorage.get<string>('dbgRunDoneTimes') ?? '7000,14000'
    const ts = times.split(',').map((x) => parseInt(x.trim())).filter((x) => !isNaN(x) && x >= 0)
    const list = ts.length > 0 ? ts : [7000, 14000]
    console.info('hmh dbg: schedule run.' + kind + ' x' + list.length + ' for session ' + sid + ' at ' + list.join('/') + 'ms')
    list.forEach((ms, i) => {
      setTimeout(() => {
        console.info('hmh dbg: inject run.' + kind + ' #' + (i + 1) + ' (fg=' + (AppStorage.get<boolean>('appForeground') ?? true) + ')')
        this.handleFrame(mk(i + 1), sid)
      }, ms)
    })
  }


  /** v7 O3-10 E12: 回放会话历史 → items(只认 user/assistant, 最后 40 条; 与 Windows historyItems 同构)。
   *  回放期间若 SSE 已推来新事件(会话正在跑), 以当前 items 为准合入(回放在前, 新事件在后)。*/
  private async replayHistory(sessionId: string): Promise<void> {
    try {
      const det = await this.api().getJson<SessionDetail>(`/api/sessions/${sessionId}`)
      const msgs: SessionMessage[] = Array.isArray(det.messages) ? det.messages : []
      if (msgs.length === 0) {
        // FIX-22 B2: 历史为空 → 不动 items(新会话本就为空; 演示种子会话的流由 sessionDetail 内回放帧经 handleFrame 产出)
        return
      }
      const loaded: StreamItem[] = []
      for (const m of msgs) {
        if (m.role === 'user' || m.role === 'assistant') {
          const it = new StreamItem()
          it.kind = m.role === 'user' ? 'user' : 'assistant'
          it.id = m.role === 'user' ? `h-u-${loaded.length}` : `h-a-${loaded.length}`
          it.text = typeof m.text === 'string' ? m.text : ''
          loaded.push(it)
        }
      }
      const tail = loaded.length > 40 ? loaded.slice(loaded.length - 40) : loaded
      // 回放期间用户可能已切走; 只在仍是同一会话时落盘
      if (this.chat.sessionId !== sessionId) {
        return
      }
      // 去重: 实时流已推来的 user 条目文本与历史最后一条 user 相同 → 历史不再重复
      const live = this.chat.items
      const merged: StreamItem[] = tail.slice()
      for (const it of live) {
        if (it.id.startsWith('h-')) {
          continue
        }
        merged.push(it)
      }
      this.chat.items = merged
      this.notifyChat()
    } catch (e) {
      // 回放失败不影响实时流
    }
  }

  /** LOC-F3b(Windows App.tsx L207-220 queueFallback): 排队兜底 —— 到点还在排队, 就当内核没排上: 占位与「排队中」标记一起撤。 */
  private cancelQueueFallback(): void {
    if (this.queueFallback >= 0) {
      clearTimeout(this.queueFallback)
      this.queueFallback = -1
    }
  }

  private armQueueFallback(): void {
    this.cancelQueueFallback()
    this.queueFallback = setTimeout(() => {
      this.queueFallback = -1
      if (this.chat.wait === null || !this.chat.wait.queued) {
        return
      }
      this.chat.wait = null
      this.chat.queuedId = ''
      this.notifyChat()
    }, QUEUE_FALLBACK_MS)
  }

  /** LOC-F3b(Windows send L931-934): POST /api/task 答复带 queued:true —— 这条任务排了队, 轮到它开始(run.started)之前气泡下方标「排队中」, 不计时。 */
  markQueued(uid: string): void {
    this.chat.wait = reduceWait(this.chat.wait, waitAction('queued'))
    this.chat.queuedId = uid
    this.notifyChat()
  }

  /** LOC-F3b(Windows interrupt L948-953): 用户点了停止 —— 等待占位与排队标记立刻撤下, 进行中的思考块到此结束;
   *  记下会话与时刻(其后 STOP_GRACE_MS 内这个会话的失败按「已停止」说, 内核怎么措辞不可知)。 */
  requestStop(sessionId: string): void {
    this.cancelQueueFallback()
    this.chat.wait = null
    this.chat.queuedId = ''
    this.chat.items = closeThinking(this.chat.items, Date.now())
    this.chat.stopSessionId = sessionId
    this.chat.stoppedAt = Date.now()
    this.notifyChat()
  }

  /** v7 O3-10: 本地发送原文(run.started 回流去重键, Windows sentRef) */
  markSent(text: string): void {
    this.chat.lastSentText = text
  }

  /**
   * FIX-19: Windows App.tsx L836-842 optimistic send segment. BEFORE the POST: set running, record the
   * dedupe key (lastSentText) and push the local user row (clears lastError). Order matters: the demo
   * runtime emits run.started synchronously inside POST /api/task, and the reducer dedupes run.started
   * by lastSentText tail-match; with an empty key it pushes a row and the local push adds a second one
   * (= the user bubble rendered twice in v7-fix14-demo-send-light).
   */
  sendOptimistic(text: string, shownText: string = text): string {
    this.chat.running = true
    this.chat.queuePosition = 0
    this.chat.lastSentText = text
    // LOC-F3b(Windows send L916-922): 发送后立刻进入等待 —— 助手占位 + 状态文字, 直到第一段内容到来; 「排队中」标记清空
    this.cancelQueueFallback()
    const w: WaitState = {
      text: text,
      queued: false,
      since: Date.now()
    }
    this.chat.wait = w
    this.chat.queuedId = ''
    return this.pushLocalUser(shownText)   // LOC-F3g:显示文字可以带附件前缀; 去重键与等待态上面仍用正文
  }

  /**
   * FIX-19 + LOC-F3b(Windows App.tsx L927-930, WFB1): 发送失败 —— 占位撤下, 出一张「发送失败, 请重试」的卡
   * (failures 里一条: code SEND_FAILED, message = 发送失败那句, 后面可跟「 [code]」; runId = err.noRun), 并复位运行态。
   * message 由调用方按 Windows 的规则拼好传进来。纯状态; 宿主机的 tests/fix19-send-order.test.ts 有一份逐行对应的镜像。
   */
  pushSendError(message: string, sessionId: string, runLabel: string): void {
    const incoming = new FailureIncoming()
    incoming.id = 'send-' + Date.now().toString()
    incoming.sessionId = sessionId
    incoming.runId = runLabel
    incoming.failures = [new FailureEntry('SEND_FAILED', message)]
    this.chat.wait = null
    this.chat.items = appendFailure(this.chat.items, incoming, Date.now())
    this.chat.running = false
    this.chat.streaming = false
    this.chat.streamBuf = ''
    this.notifyChat()
  }

  /** v7 O3-10: 本地即时上屏用户消息(Windows App.tsx L842 optimistic); 调用方随后 markSent */
  pushLocalUser(text: string): string {
    const it = new StreamItem()
    it.kind = 'user'
    it.id = `local-${Date.now()}`
    it.text = text
    it.sent = text   // LOC-F3b(Windows UserItem.sent): run.started 回流按它去重(RunFeedback.findEcho)
    this.chat.items = this.chat.items.concat([it])
    this.chat.lastError = ''
    this.notifyChat()
    return it.id
  }

  /** FIX-23: 中断 → 清空上一次运行结果(Windows App.tsx L861 interrupt setRunStatus('')) */
  clearRunResult(): void {
    this.lastRunResult = ''
  }

  /** v7 O3-10: 审批卡本地置 decided(Windows ChatStream decide) */
  decideApproval(id: string, granted: boolean): void {
    this.parked.delete(this.chat.sessionId)   // LOC-F3x(Windows approve L949): 批准或拒绝之后, 当前会话留着的卡清掉
    const arr = this.chat.items.slice()
    for (let i = 0; i < arr.length; i++) {
      const it = arr[i]
      if (it.kind === 'approval' && it.id === id && it.decided === null) {
        const n = new StreamItem()
        n.kind = it.kind
        n.id = it.id
        n.text = it.text
        n.name = it.name
        n.argsPreview = it.argsPreview
        n.risk = it.risk
        n.approvalId = it.approvalId
        n.sessionId = it.sessionId
        n.decided = granted
        arr[i] = n
      }
    }
    this.chat.items = arr
    this.notifyChat()
  }
  stopSse(): void {
    if (this.sse !== null) {
      this.sse.close()
      this.sse = null
    }
  }

  /** v3 棒3:页面拉到的 /api/state 也归仓+广播(与 SSE state 帧同一条路,
   * 让总览/会话列表/顶栏全部即时吃到同一份状态) */
  adoptServerState(s: StateObj): void {
    this.serverState = s
    this.notifyServer()
  }

  private notifyChat(): void {
    const rev = AppStorage.get<number>('chatRev') ?? 0
    AppStorage.setOrCreate('chatRev', rev + 1)
    for (const l of this.listeners) {
      l.onChatState(this.chat)
    }
  }

  private notifyServer(): void {
    const rev = AppStorage.get<number>('serverRev') ?? 0
    AppStorage.setOrCreate('serverRev', rev + 1)
    // v7 O3-2: 工具栏数据发布(Windows App.tsx providers.length / state.model;Toolbar 经 @StorageProp 订阅)
    const st = this.serverState
    if (st !== null) {
      const pv = st.providers
      AppStorage.setOrCreate('providerCount', pv instanceof Array ? (pv as Object[]).length : 0)
      AppStorage.setOrCreate('currentModel', typeof st.model === 'string' ? st.model : '')
      // LOC-F2a(Windows App.tsx L91 modelKnown): 已经从内核读到过一次状态; needsModelSetup(known, model) 据此判断要不要拦发送
      AppStorage.setOrCreate('modelKnown', true)
      // FIX-6: 主机圆点 tooltip「runtime {v} · {地址}」(Windows App.tsx L1013; 地址为实际连接的内核, 平台差异 D-11)
      AppStorage.setOrCreate('hostVersion', typeof st.daemonVersion === 'string' ? st.daemonVersion : '')
    }
    for (const l of this.listeners) {
      l.onServerState(this.serverState)
    }
  }

  /** FIX-10(6): 启动 bootstrap 连不上入口时发布 host 失效(与 notifySse 同键): 设置内核页 connFailNote / 状态点「未连接」据此显示。
   *  不静默切演示数据(demoMode 只在 baseUrl 为空时为 true)。 */
  markHostUnreachable(msg: string): void {
    this.notifySse(false, msg)
  }

  /** O3-9 监督者加项: 测试连接 / 保存成功后发布 host 可达(与 notifySse 同键: sseConnected / hostState=ready / hostAddr, 清 hostLastError)。
   *  SSE 若未在跑(baseUrl 为空或此前连不上)则一并拉起, 与 bootstrap 同路径。 */
  markHostReachable(): void {
    if (this.baseUrl !== '' && !this.sseConnected) {
      this.startSse('')
      return
    }
    this.notifySse(true, '')
  }

  private notifySse(connected: boolean, msg: string): void {
    this.sseConnected = connected
    this.sseMessage = msg
    AppStorage.setOrCreate('sseConnected', connected)
    // v7 O3-2 B7: host 状态点(Windows hostState;本平台仅 连接/未连接 二值 → ready / off)
    AppStorage.setOrCreate('hostState', connected ? 'ready' : 'off')
    // LOC-F2a(Windows App.tsx L298): host 状态离开 ready → 还没有可依赖的 model(不算「没配置」, 输入区不拦不提示)
    if (!connected) {
      AppStorage.setOrCreate('modelKnown', false)
    }
    // FIX-6: 未连接时 tooltip = 最近一次错误(Windows hostInfo.lastError); 已连接时 hostAddr = baseUrl 去 scheme/路径
    if (!connected && msg !== '') {
      AppStorage.setOrCreate('hostLastError', msg)
    }
    if (connected) {
      AppStorage.setOrCreate('hostLastError', '')
      AppStorage.setOrCreate('hostAddr', hostAddrOf(this.baseUrl))
    }
    for (const l of this.listeners) {
      l.onSseStatus(connected, msg)
    }
  }

  /** LOC-3 缺陷 4b: 回前台时若上次发布因「通知已关闭(1600004)」被拒, 请求一次系统通知开关(requestEnableNotification 弹系统授权框;
   *  Windows 通知默认可用无需授权, 本系统必须用户开启 —— 没有这一步通知永远不出)。只请求一次, 用户拒绝不再打扰。 */
  requestNotifyOnce(): void {
    if (!this.notifySwitchOff || this.notifyAsked) {
      return
    }
    this.notifyAsked = true
    try {
      notificationManager.requestEnableNotification().then((): void => {
        hilog.info(0, 'HMH-NOTIFY', 'requestEnableNotification ok')
      }).catch((e: object): void => {
        hilog.error(0, 'HMH-NOTIFY', 'requestEnableNotification failed %{public}s', JSON.stringify(e))
      })
    } catch (e) {
      hilog.error(0, 'HMH-NOTIFY', 'requestEnableNotification threw %{public}s', JSON.stringify(e))
    }
  }

  /** O3-12 A14 + FIX-18: 规则在 Notify.notifyPlan(纯逻辑, 可单测)。
   * 前台判定 = appForeground(EntryAbility onForeground/onBackground) && winActive(A12 窗口焦点) ——
   * 对齐 Windows 的 win.isFocused(): 窗口被盖住但应用未最小化时也算失焦, 完成/失败通知照弹。 */
  private async publishNotify(kind: string, name: string, sessionId: string): Promise<void> {
    // LOC-3 缺陷 4: wantAgent.getWantAgent(info) 返回 Promise(无 callback 形式), 旧实现未 await → 把 Promise 当 WantAgent 传给
    //   publish → ANS 报「null wantAgent」丢弃通知(2026-12-09 深开鸿实机 hilog C01203/Ans); 改 async/await, publish 失败写 hilog 不再静默。
    const appFg = AppStorage.get<boolean>('appForeground') ?? true   // 应用在前台(EntryAbility onForeground/onBackground)
    const winFg = AppStorage.get<boolean>('winActive') ?? true         // 窗口有焦点(A12: windowEvent / windowStatusChange / windowVisibilityChange)
    const focused = appFg && winFg
    const plan = notifyPlan(kind, focused, name, sessionId)
    if (!plan.publish) {
      console.info('hmh notify: skip kind=' + kind + ' (appForeground=' + appFg + ' winActive=' + winFg + ')')
      return
    }
    const id = plan.id
    const decision = shouldNotify(id, Date.now(), this.lastNotify)
    if (!decision.shouldPublish) {
      return
    }
    try {
      const want: Want = {
        bundleName: 'com.hmh.desktop.ohos',
        abilityName: 'EntryAbility'
      }
      const agent = await wantAgent.getWantAgent({
        wants: [want],
        operationType: wantAgent.OperationType.START_ABILITY,
        requestCode: 0
      } as wantAgent.WantAgentInfo)
      const req: notificationManager.NotificationRequest = {
        id: id,
        content: {
          notificationContentType: notificationManager.ContentType.NOTIFICATION_CONTENT_BASIC_TEXT,
          normal: {
            title: t(plan.titleKey, loc()),
            text: fmt(t(plan.bodyKey, loc()), plan.arg),
          } as notificationManager.NotificationBasicContent
        } as notificationManager.NotificationContent,
        notificationSlotType: notificationManager.SlotType.SOCIAL_COMMUNICATION,
        wantAgent: agent
      } as notificationManager.NotificationRequest
      console.info('hmh notify: publish id=' + id + ' kind=' + kind + ' title=' + t(plan.titleKey, loc()) + ' text=' + fmt(t(plan.bodyKey, loc()), plan.arg))
      await notificationManager.publish(req)
    } catch (e) {
      // 通知失败不影响业务流(未授权/无slot), 但要留痕(LOC-3 缺陷 4: 此前静默吞错, 通知不出无任何线索)
      const code = (e as Record<string, number>)['code']
      if (code === 1600004) {
        this.notifySwitchOff = true   // 通知开关关闭 → 下次回前台请求一次开启(requestNotifyOnce)
      }
      hilog.error(0, 'HMH-NOTIFY', 'publish failed kind=%{public}s %{public}s', kind, JSON.stringify(e))
    }
  }
}

/** O3-12 K: 系统语言(LocalizationKit; 取不到按 en) */
function sysLang(): string {
  try {
    return i18n.System.getSystemLanguage()
  } catch (e) {
    return 'en'
  }
}

/** O3-12 J: 系统级减弱动效 = ⚠️ 平台约束。
 *  @ohos.accessibility isAnimationReduceEnabledSync / onAnimationReduceStateChange 在 SDK d.ts 存在但 @since 23,
 *  本项目 compileSdkVersion 20(API 20 级 KaihongOS 6.1.1.17)→ 编译器不可见、运行时也无此 API。
 *  Windows 双路(系统 prefers-reduced-motion + 应用开关)在本平台只剩应用开关(KEY_REDUCE_MOTION)。登记对照表 D-9 补充行。 */
function sysReduceMotion(): boolean {
  return false
}

function loc(): Locale {
  const l = AppStorage.get<string>('locale') ?? 'zh'
  return l === 'en' ? 'en' : 'zh'
}

/** 模板插值: '{tool} 等待你的批准'.fmt(tool) / '会话 {sid} 的任务已完成'.fmt(sid) */
export function fmt(tpl: string, arg: string): string {
  return tpl.replace('{tool}', arg).replace('{sid}', arg).replace('{n}', arg)
}
