import { UIAbility, AbilityConstant, Want, Configuration, ConfigurationConstant } from '@kit.AbilityKit'
import { window, display } from '@kit.ArkUI'
import { AppStore } from '../model/AppStore'
import { autoWizardAtBoot } from '../model/FirstRun'
import { bootstrapAfterPrefs } from '../model/Bootstrap'
import { Th } from '../theme/Theme'
import { WinEnv } from '../model/WinEnv'
import { pickLocale } from '../model/I18n'

/** 解析 E2E/debug want 参数(hmhUrl / hmhToken / hmhWin), 三处共用 */
/** O3-17 取证: hmhPanel=palette|shortcuts|toast → AppStorage panelReq + panelReqRev(Index @Watch 消费); 空值不动 */
function applyPanelParam(p: Record<string, Object> | undefined): void {
  const v = wantParam(p, 'hmhPanel')
  if (v === '') {
    return
  }
  AppStorage.setOrCreate('panelReq', v)
  AppStorage.setOrCreate('panelReqRev', (AppStorage.get<number>('panelReqRev') ?? 0) + 1)
  console.info('hmhPanel want param = ' + v)
}

function wantParam(p: Record<string, Object> | undefined, k: string): string {
  const v = p !== undefined ? p[k] : undefined
  return typeof v === 'string' ? v as string : ''
}

/** LOC-F3j(2026-12-13):跑一步同步的窗口设置(挂监听这类)。本系统上有的窗口事件不支持,注册时同步抛 code 801 ——
 *  以前 try 块里排在它后面的语句全都执行不到(启动日志里每次都有 forceFloat skipped {"code":801})。现在只记一条警告,其余照常执行。 */
function optionalSync(label: string, fn: () => void): void {
  try {
    fn()
  } catch (e) {
    console.warn(label + ' skipped: ' + JSON.stringify(e))
  }
}
export default class EntryAbility extends UIAbility {
  /** 窗口记忆去抖定时器(矩形变化 600ms 内只存一次) */
  private rectTimer: number = -1
  private resizeTimer: number = -1   // LOC-F3t:内容区尺寸变化的去抖(250ms)
  private floorTries: number = 0   // LOC-F3t:最小窗口这一轮已经拉回几次(最多 1 + 3 次)
  private winReadyAt: number = 0   // LOC-F3t:这之前内容区的尺寸变化不记忆(启动时窗口从系统的默认尺寸变到记忆 / 默认尺寸的那一下不算)

  onCreate(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    console.info('HMH Desktop EntryAbility onCreate')
    // v7 FIX-4(2): 系统标题栏跟随应用外观 —— Th.apply(pref) 末尾回调此处 → setColorMode(DARK/LIGHT/NOT_SET)。
    //   仅主线程可调(ApplicationContext.d.ts L558, since 18); 结果 console 打印, 供 hilog 实证。
    Th.onColorMode = (pref: string): void => {
      try {
        const appCtx = this.context.getApplicationContext()
        const cm = pref === 'dark' ? ConfigurationConstant.ColorMode.COLOR_MODE_DARK
          : pref === 'light' ? ConfigurationConstant.ColorMode.COLOR_MODE_LIGHT
            : ConfigurationConstant.ColorMode.COLOR_MODE_NOT_SET
        appCtx.setColorMode(cm)
        console.info('[HMH] setColorMode pref=' + pref + ' -> ' + JSON.stringify(cm))
      } catch (e) {
        console.error('[HMH] setColorMode failed: ' + JSON.stringify(e))
      }
    }
    const store = AppStore.get()
    // v7 O3-1: 调试窗宽通道 aa start --ps hmhWin 1060x688(内容区设为该尺寸; 不读不写窗口记忆, 正式路径为空)
    const pw = wantParam(want.parameters as Record<string, Object>, 'hmhWin')
    WinEnv.debugWin = pw !== '' && WinEnv.parseWin(pw) !== null ? pw : ''
    store.initPrefs(this.context).then(() => {
      // E2E/debug 通道:aa start --ps hmhUrl <url> --ps hmhToken <token> 直达配置(仅 LAN 调试用)
      const p = want.parameters as Record<string, Object>
      const u = wantParam(p, 'hmhUrl')
      const t = wantParam(p, 'hmhToken')
      if (u !== '' || t !== '') {
        const baseUrl = u !== '' ? u : store.baseUrl
        const token = t !== '' ? t : store.token
        store.saveConfig(baseUrl, token).then(() => {
          console.info('config applied from want parameters')
        })
      }
      // v7 O3-9: 向导调试通道 aa start --ps hmhWizard hold|miss(hold = 检测页不自动跳; miss = 检测强制未命中 → 进选择页; 仅截图用)
      // v7 O3-9: 语言调试通道 aa start --ps hmhLocale zh|en(与语言菜单同路径 saveLocale; 截图对齐中文基准用)
      const lc = wantParam(p, 'hmhLocale')
      const localeReady = (lc === 'zh' || lc === 'en') ? store.saveLocale(lc) : Promise.resolve()
      if (lc === 'zh' || lc === 'en') {
        localeReady.then(() => { console.info('locale applied from want parameter: ' + lc) })
      }
      // v7 O3-10: 外观调试通道 aa start --ps hmhTheme light|dark(与设置页同路径 saveTheme; 深/浅截图对齐用)
      const th = wantParam(p, 'hmhTheme')
      if (th === 'light' || th === 'dark') {
        store.saveTheme(th).then(() => { console.info('theme applied from want parameter: ' + th) })
      }
      // FIX-25: 材质取证通道 aa start --ps hmhSolid 1|0(与设置页「减少透明度」同路径 saveReduceTransparency → Th.setReduceTransparency; parity-dump --solid 用)
      const solid = wantParam(p, 'hmhSolid')
      if (solid === '1' || solid === '0') {
        store.saveReduceTransparency(solid === '1').then(() => { console.info('reduceTransparency applied from want parameter: ' + solid) })
      }
      const wz = wantParam(p, 'hmhWizard')
      AppStorage.setOrCreate('wizDebug', wz === 'hold' || wz === 'miss' ? wz : '')
      // v7 O3-10 E5: 审批卡调试通道 aa start --ps hmhApproval 1(SSE 连上后对当前会话注入一条假的 approval.required; 仅截图用)
      const apv = p !== undefined ? p['hmhApproval'] : undefined
      AppStorage.setOrCreate('dbgApproval', wantParam(p, 'hmhApproval') === '1')
      // LOC-F3u 取证: --ps hmhApprovalOther <会话 id> 把上面那一条注入成「别的会话」的(仅截图用; 正式路径为空)
      AppStorage.setOrCreate('dbgApprovalOther', wantParam(p, 'hmhApprovalOther'))
      // LOC-F3x 取证: --ps hmhApprovalOnce 1 → 调试钩子的注入只发生一次(仅截图用; 正式路径为 false)
      AppStorage.setOrCreate('dbgApprovalOnce', wantParam(p, 'hmhApprovalOnce') === '1')
      // O3-12 A14: 通知取证钩子 aa start --ps hmhRunDone completed|failed(SSE 连上后注入 run.completed/failed 信封, 仅日志用)
      const rd = wantParam(p, 'hmhRunDone')
      AppStorage.setOrCreate('dbgRunDone', rd === 'completed' || rd === 'failed' ? rd : '')
      AppStorage.setOrCreate('dbgRunDoneTimes', wantParam(p, 'hmhRunDoneTimes'))
      if (wz !== '') {
        // 调试:直接重开向导(resetWizard → wizardOpen), 与设置页「重新配置」同路径, 免走 UI 点击。
        // Index.aboutToAppear(prefsReady 后挂载)会把 wizardOpen 置 false → 延迟 1.5s 再开。
        // 语言先落盘(同参 hmhLocale)再重开, 否则向导 aboutToAppear 可能早于 saveLocale(Wizard 侧另有 localeRev @Watch 兜底)。
        localeReady.then(() => store.resetWizard()).then(() => {
          console.info('wizard reopened from want parameter: ' + wz)
          setTimeout(() => { AppStorage.setOrCreate('wizardOpen', true) }, 1500)
        })
      }
      // O3-12 J: 系统级减弱动效 = 平台约束(accessibility API @since 23 > compileSdk 20, 见 AppStore.sysReduceMotion); 只剩应用开关.
      console.info('AppStore prefs ready')
      // FIX-14: 演示模式取证通道 aa start --ps hmhDemo 1(内存开关 enterDemo, 不写 prefs, 真实地址/令牌原样保留; 仅截图用)
      if (wantParam(p, 'hmhDemo') === '1') {
        console.info('hmhDemo want param = 1 -> enterDemo')
        store.enterDemo()
      }
      // O3-17: 取证通道 aa start --ps hmhPanel palette|shortcuts|toast(仅证据截图用; Index onPanelReq 消费)
      applyPanelParam(p)
      store.scheduleDebugRunDone()   // O3-12 A14 取证钩子(仅 --ps hmhRunDone 时有效)
      // LOC-F1(Windows App.tsx L323-329 首启自动弹向导, 1:1): 判定必须在 prefs 载入之后 —— 本系统 loadContent 不等 initPrefs,
      //   Index.aboutToAppear 可能先跑而只读到 @State 初值(wizardDone=false / baseUrl=''), 判定成为竞态:
      //   全新安装碰巧同值; 「取消向导后二次冷启动」读不到已落盘的 wizardDone=true → 向导重弹(实机复现)。
      //   放这里: hmhDemo(上面)已置 demoActive, 向导「先体验」/ 设置页演示入口同理不叠加; 未走完向导且未配置 → 进欢迎页。
      if (autoWizardAtBoot(store.wizardDone, store.baseUrl, store.isDemoByChoice())) {
        AppStorage.setOrCreate('wizardOpen', true)
      }
      // P0.2: launch auto-reconnect (health check + global SSE) when configured
      bootstrapAfterPrefs()
    }).catch((e: object) => {
      console.error('AppStore initPrefs error: ' + JSON.stringify(e))
    })
  }

  onNewWant(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    const p = want.parameters as Record<string, Object>
    const u = wantParam(p, 'hmhUrl')
    const t = wantParam(p, 'hmhToken')
    if (u !== '' || t !== '') {
      const store = AppStore.get()
      const baseUrl = u !== '' ? u : store.baseUrl
      const token = t !== '' ? t : store.token
      store.saveConfig(baseUrl, token).then(() => {
        console.info('config re-applied from want parameters')
        bootstrapAfterPrefs()
      })
    }
    // v7 O3-1: 热启动也接受 hmhWin(窗口已存在 → 直接按内容区尺寸重设)
    const pw = wantParam(p, 'hmhWin')
    const sz = WinEnv.parseWin(pw)
    if (sz !== null && WinEnv.main !== null) {
      WinEnv.debugWin = pw
      this.applyContentSize(WinEnv.main, sz[0], sz[1])
    }
    // O3-17: 热启动也接受 hmhPanel(面板开着时再 aa start 同参 = 重开, 用于重拍)
    applyPanelParam(p)
    // FIX-25: 热启动也接受 hmhSolid 1|0(aa start 热启不重跑 onCreate; 与冷启同一条 saveReduceTransparency 链路)
    const solidHot = wantParam(p, 'hmhSolid')
    if (solidHot === '1' || solidHot === '0') {
      AppStore.get().saveReduceTransparency(solidHot === '1').then(() => { console.info('reduceTransparency re-applied from want parameter: ' + solidHot) })
    }
  }

  onDestroy(): void {
    console.info('HMH Desktop EntryAbility onDestroy')
    AppStore.get().stopSse()
    // LOC-F3t:摘掉内容区尺寸的回调, 没跑完的去抖不留下
    WinEnv.resizeSink = null
    clearTimeout(this.resizeTimer)
  }

  /** v7 O3-1: 内容区尺寸 → resize(本系统实测 resize(h) 即内容高, 窗口帧 = h + decorBarH 53; 不再额外加) */
  private applyContentSize(win: window.Window, cw: number, ch: number): void {
    const w = cw
    const h = ch
    win.resize(w, h).then(() => {
      console.info('v7 hmhWin resize content ' + cw + 'x' + ch + ' (requested h=' + h + ', frame ≈ ' + (h + WinEnv.decorBarH) + ')')
    }).catch((e: object) => console.warn('hmhWin resize skipped: ' + JSON.stringify(e)))
  }

  /** v7 O3-1 A1: 记忆当前矩形(去抖 600ms; 调试窗宽模式下不写)。
   *  LOC-F3t:这里同时是内容区尺寸变化的入口(Index 的 onAreaChange → WinEnv.contentResized → 去抖 250ms → 这里;本系统
   *  win.on('windowRectChange') 回 801, 原先只挂在它上面, 所以这份记忆和下面 A2 的兜底从未执行过)。
   *  A2 的兜底:小于 560×600 内容区的窗口拉回 —— 先把 windowRect 换成内容区的尺寸(宽就是矩形的宽;高 = 矩形高 − titleBarH),再把 resize() 的入参换算回去(见 WinEnv.frameW 旁的说明);
   *  拉回之后每 400ms 再看一次, 还小就再拉, 最多三次。 */
  private rememberRect(win: window.Window): void {
    if (WinEnv.debugWin !== '') {
      return
    }
    // A2 兜底: 本系统 setWindowLimits 回 801 → 应用层把小于 560×600 内容区的窗口拉回
    try {
      const r0 = win.getWindowProperties().windowRect
      const wNow = r0.width
      const hNow = r0.height - WinEnv.titleBarH
      if (wNow < WinEnv.minW || hNow < WinEnv.minH) {
        const w2 = wNow < WinEnv.minW ? WinEnv.minW : wNow
        const h2 = hNow < WinEnv.minH ? WinEnv.minH : hNow
        console.info('v7 min-size enforced content ' + wNow + 'x' + hNow + ' → ' + w2 + 'x' + h2)
        this.floorTries += 1
        // resize() 的入参不是内容区的尺寸:入参 (w, h) 得到的内容区是 (w + frameW, h + decorBarH − titleBarH)(本系统实测), 所以反过来减
        win.resize(w2 - WinEnv.frameW, h2 - (WinEnv.decorBarH - WinEnv.titleBarH)).then(() => {
          if (this.floorTries < 4) {
            setTimeout(() => { this.rememberRect(win) }, 400)
          }
        }).catch((e: object) => console.warn('min-size resize skipped: ' + JSON.stringify(e)))
      } else {
        this.floorTries = 0
      }
    } catch (e) {
      // best effort
    }
    if (this.rectTimer >= 0) {
      clearTimeout(this.rectTimer)
    }
    this.rectTimer = setTimeout(() => {
      this.rectTimer = -1
      try {
        const r = win.getWindowProperties().windowRect
        AppStore.get().saveWinRect(r.left, r.top, r.width, r.height).catch((e: object) => console.warn('winRect save skipped: ' + JSON.stringify(e)))
        console.info('v7 winRect saved ' + r.left + ',' + r.top + ' ' + r.width + 'x' + r.height)
      } catch (e) {
        // best effort
      }
    }, 600)
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    console.info('HMH Desktop EntryAbility onWindowStageCreate')
    // HIG 项2 冷启动兜底:系统已处深色而偏好为 system 时,初始化即跟随
    // (onConfigurationUpdate 只覆盖运行中的系统切换,不覆盖冷启动初始态)
    const cfg = this.context.config
    if (cfg !== undefined) {
      Th.onSystemColorMode(cfg.colorMode === ConfigurationConstant.ColorMode.COLOR_MODE_DARK)
    }
    // FIX-28: 随包等宽字体 JetBrains Mono 在 pages/Index.aboutToAppear 注册(UI 上下文内, 与探针实证一致);
    //   此处 loadContent 之前注册会被系统静默吞掉且**占住 familyName**, 之后页面内再注册不生效(真机实测卡宽 156 不变)。
    //   见 docs/FONTS.md。
    windowStage.loadContent('pages/Index', (err) => {
      if (err.code) {
        console.error(`Failed to load UI content: ${err.message}`)
        return
      }
      console.info('UI content loaded successfully')
      // 2026-10-31 终修:锁浮动窗——本系统(KaihongOS 6.1.1.10 PC)最大化态下
      // 鼠标命中测试整体错位到标题栏(ContainerModalTitleRow 吞掉一切点击;
      // 浮动态鼠标完全正常,实测)=用户"整个 GUI 点不动"的真相。窗口模式会被
      // 系统跨安装记忆,故立即 restore + 1.2s 后再 restore 压过记忆。勿点最大化按钮:此系统
      // 版本上会复发鼠标失灵(待深开鸿修复)。
      // v7 O3-1(对照表 A1/A2): 恢复记忆的尺寸与位置(无记忆 → 默认 1150×680 内容区);
      //   最小 560×600(Windows 基准; 本平台加 37px 系统标题栏); 调试窗宽(hmhWin)优先于记忆。
      const forceFloat = (): void => {
        try {
          const win = windowStage.getMainWindowSync()
          WinEnv.main = win
          this.winReadyAt = Date.now() + 2500   // LOC-F3t:下面 1500ms 后还有一次屏内钳制, 等它过去再开始记忆窗口矩形
          WinEnv.ctx = this.context   // v7 O3-2: ⋯ 菜单 退出 / 检查更新 openLink
          // LOC-F3j(2026-12-13):窗口活动状态先写成当前值。它原先是整个 try 块的最后一句 —— 上面任何一个监听在本系统上
          //   不被支持(同步抛 code 801),块就在那里退出,这一句永远执行不到,选中行的失焦样式因此从未生效
          AppStorage.setOrCreate('winActive', win.isFocused())
          win.restore().catch((e: object) => console.warn('restore skipped: ' + JSON.stringify(e)))
          // A2 最小窗口(一次设好; 失败不影响其余)
          win.setWindowLimits({ minWidth: WinEnv.minW, minHeight: WinEnv.minH }).catch((e: object) => console.warn('minLimits skipped: ' + JSON.stringify(e)))
          // A1: 记忆 → resize + move; 否则默认尺寸
          const dbg = WinEnv.parseWin(WinEnv.debugWin)
          if (dbg !== null) {
            this.applyContentSize(win, dbg[0], dbg[1])
          } else {
            AppStore.get().loadWinRect().then((r: number[] | null) => {
              if (r === null) {
                win.resize(WinEnv.defW, WinEnv.defH).catch((e: object) => console.warn('resize skipped: ' + JSON.stringify(e)))
              } else {
                win.resize(r[2] - WinEnv.frameW, r[3] - WinEnv.decorBarH).then(() => {   // LOC-F3t:记住的是窗口帧的矩形, resize() 要的是内容区的尺寸(差 frameW / decorBarH)—— 原样传回去, 每次恢复都会长 10×53(探针包上日志:1249×1026 → 1259×1079 → 1269×1132)
                  const c = WinEnv.clampToScreen(r[0], r[1], r[2], r[3])
                  return win.moveWindowTo(c[0], c[1])
                }).catch((e: object) => console.warn('restore rect skipped: ' + JSON.stringify(e)))
                console.info('v7 window memory restored ' + r[0] + ',' + r[1] + ' ' + r[2] + 'x' + r[3])
              }
            }).catch((e: object) => console.warn('loadWinRect skipped: ' + JSON.stringify(e)))
          }
          // v7 O1b-1:屏内钳制——浮动窗被系统恢复到 x=211 时右缘 1361 > 屏宽 1280, 检查器/尾随区被裁
          //   取屏宽高 + 当前窗口位置, 超界则 moveWindowTo 到屏内(保持浮动态, 不动最大化)
          setTimeout(() => {
            try {
              const props = win.getWindowProperties()
              const wr = props.windowRect
              // O2-d/O3-1: 底界用 WinEnv.availH()(availableHeight 在本系统不排任务栏, 取与任务栏预留的较小值)
              const c = WinEnv.clampToScreen(wr.left, wr.top, wr.width, wr.height)
              const x = c[0]; const y = c[1]; const w = c[2]; const h = c[3]
              const shAvail = WinEnv.availH()
              const moved = x !== wr.left || y !== wr.top
              if (moved) {
                win.moveWindowTo(x, y).catch((e: object) => console.warn('clamp move skipped: ' + JSON.stringify(e)))
                if (wr.top + wr.height > shAvail) {   // O3-1: 窗口底越可用底界 → 缩高到可用区内(不依赖 moved; 实测 796>754 漏缩)
                  //   注意: 本系统 resize() 请求高 ≈ 内容高 + 53(边框+标题栏), 故目标 = 可用底 − 窗口顶 − 53 + 内容修正
                  const targetH = shAvail - wr.top - WinEnv.decorBarH - 4   // 帧底 = top + 请求高 + 53 ≤ 可用底
                  console.info('v7 availH=' + shAvail + ' display.availableHeight=' + display.getDefaultDisplaySync().availableHeight + ' taskbar reserve=' + WinEnv.taskbarReserve)
                  win.resize(w - WinEnv.frameW, targetH).catch((e: object) => console.warn('shrink skipped: ' + JSON.stringify(e)))   // LOC-F3t:同上, 宽换成内容区的
                }
                console.info('v7 window clamped to ' + x + ',' + y + ' (' + w + 'x' + h + ')')
              } else {
                console.info('v7 window in-screen ' + x + ',' + y + ' (' + w + 'x' + h + ')')
              }
            } catch (e) {
              console.warn('clamp skipped: ' + JSON.stringify(e))
            }
          }, 1500)
          // LOC-F3t:内容区尺寸变化 → 去抖 250ms → rememberRect(本系统 windowRectChange 回 801, 下面那四个包里的第一个收不到;
          //   Index 在三栏区的 onAreaChange 里调 WinEnv.contentResized)。四个监听包照旧连着注册(LOC-F3j 的测试盯着它们的顺序)
          WinEnv.resizeSink = (): void => {
            if (Date.now() < this.winReadyAt) {   // LOC-F3t:启动那一下(窗口从系统的默认尺寸变到记忆 / 默认尺寸)不记忆 —— 探针包上它把系统的默认尺寸(1200×875)记了下来
              return
            }
            if (this.resizeTimer >= 0) {
              clearTimeout(this.resizeTimer)
            }
            this.resizeTimer = setTimeout(() => {
              this.resizeTimer = -1
              this.rememberRect(win)
            }, 250)
          }
          // A1: 矩形变化 → 去抖记忆; A12: 失焦/获焦 → AppStorage winActive(Sidebar 选中行读取)
          optionalSync('rectChange', () => {
            win.on('windowRectChange', () => { this.rememberRect(win) })
          })
          // A12: 两个信号源叠加 —— ① 窗口级 windowEvent ② 应用级 onApplicationFocusStateChange。
          //   实机(KaihongOS 6.1.1.17): 仅靠 windowEvent 时, 被系统设置切到后台后选中行仍为 accent;
          //   应用级回调在 app 整体失焦时必达, 用它兜底。两源任一报 inactive → false; 报 active 且窗口自身 isFocused → true。
          optionalSync('windowEvent', () => {
            win.on('windowEvent', (ev: window.WindowEventType) => {
              console.info('[hmh-win] windowEvent ' + ev + ' focused=' + win.isFocused())
              if (ev === window.WindowEventType.WINDOW_ACTIVE) {
                if (win.isFocused()) { AppStorage.setOrCreate('winActive', true) }
              } else if (ev === window.WindowEventType.WINDOW_INACTIVE) {
                AppStorage.setOrCreate('winActive', false)
              }
            })
          })
          //   本工程 SDK20 无 onApplicationFocusStateChange(更高 API), 改用 Window 自带的 windowStatusChange(后台/最小化)
          //   + windowVisibilityChange(不可见) 两路兜底; 回前台(ACTIVE/可见)时以窗口自身 isFocused() 为准, 不盲置 true。
          optionalSync('windowStatusChange', () => {
            win.on('windowStatusChange', (st: window.WindowStatusType) => {
              console.info('[hmh-win] status ' + st + ' focused=' + win.isFocused())
              // SDK20 WindowStatusType 只有 UNDEFINED/FULL_SCREEN/MAXIMIZE/MINIMIZE(无 ACTIVE/BACKGROUND):
              //   MINIMIZE → 失焦; 其它状态不盲置 true, 以窗口自身 isFocused() 为准
              if (st === window.WindowStatusType.MINIMIZE) {
                AppStorage.setOrCreate('winActive', false)
              } else if (win.isFocused()) {
                AppStorage.setOrCreate('winActive', true)
              }
            })
          })
          optionalSync('windowVisibilityChange', () => {
            win.on('windowVisibilityChange', (vis: boolean) => {
              console.info('[hmh-win] visibility ' + vis + ' focused=' + win.isFocused())
              if (!vis) {
                AppStorage.setOrCreate('winActive', false)
              } else if (win.isFocused()) {
                AppStorage.setOrCreate('winActive', true)
              }
            })
          })
        } catch (e) {
          console.warn('forceFloat skipped: ' + JSON.stringify(e))
        }
      }
      forceFloat()
      setTimeout(forceFloat, 1200)
    })
  }

  /** HIG 适配项2:系统深色模式变化 → Th.onSystemColorMode(仅 system 偏好下生效)。
   * 历史差距(Theme.ets:79-86 借口注释)随本回调兑现修复。 */
  onConfigurationUpdate(newConfig: Configuration): void {
    const cm = newConfig.colorMode
    console.info('HMH EntryAbility onConfigurationUpdate colorMode=' + JSON.stringify(cm))
    Th.onSystemColorMode(cm === ConfigurationConstant.ColorMode.COLOR_MODE_DARK)
    // O3-12 K: 系统语言变化 → 无显式语言偏好时跟随(Windows getLocale = navigator.language, hmh.locale 覆盖)
    const lang = newConfig.language
    if (lang !== undefined && lang !== null && lang !== '') {
      console.info('HMH EntryAbility onConfigurationUpdate language=' + lang)
      AppStore.get().onSystemLanguage(lang)
    }
  }

  onWindowStageDestroy(): void {
    console.info('HMH Desktop EntryAbility onWindowStageDestroy')
    // A1: 关窗即存(Windows 基准 win.on('close') → saveBounds); 调试窗宽模式不写
    const win = WinEnv.main
    if (win !== null) {
      if (this.rectTimer >= 0) {
        clearTimeout(this.rectTimer)
        this.rectTimer = -1
      }
      if (WinEnv.debugWin === '') {
        try {
          const r = win.getWindowProperties().windowRect
          AppStore.get().saveWinRect(r.left, r.top, r.width, r.height).catch((e: object) => console.warn('winRect save on destroy skipped: ' + JSON.stringify(e)))
          console.info('v7 winRect saved on destroy ' + r.left + ',' + r.top + ' ' + r.width + 'x' + r.height)
        } catch (e) {
          // best effort
        }
      }
      WinEnv.main = null
    }
  }

  onForeground(): void {
    console.info('HMH Desktop EntryAbility onForeground')
    AppStore.get().requestNotifyOnce()   // LOC-3 缺陷 4b: 通知开关关闭后回前台请求一次
    AppStorage.setOrCreate('appForeground', true)   // O3-12 A14: 前台 → 任务完成/失败不弹系统通知(Windows win.isFocused())
  }

  onBackground(): void {
    console.info('HMH Desktop EntryAbility onBackground')
    AppStorage.setOrCreate('appForeground', false)
  }
}
