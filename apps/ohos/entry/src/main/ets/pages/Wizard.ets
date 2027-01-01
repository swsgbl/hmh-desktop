/**
 * v7 O3-9 首启向导 · 六步骨架(Windows SetupWizard.tsx + WizardSteps.tsx + wizard.css 1:1;对照表 §1-H)。
 *   页序 welcome / detect / select / install / config / done(当前 accent;已过 secondary;未到 fill-primary)
 *   卡:bgElevated 圆角 14 shadow-lg;品牌块 accent→purple 渐变;步骤条 6 圆点;底部常驻「‹ 上一步」「取消」
 *   点选项 = 选中并自动前进(300ms 防连点);上一步在 welcome / install 禁用(安装进行中不回退)。
 *   深开鸿等价:检测 = 探本机 127.0.0.1:7788(通 → 自动进完成;不通 → 自动进选择);
 *   安装 = 一行终端命令 + 复制 + 自动等待就绪(2s×60,既有行为不回退);配置 = Provider 4 项 / 远程地址+令牌。
 * 平台铁律:颜色一律 tc();依赖 @State 的子树直接写在 build() 里(无参 @Builder 不随 @State 重跑);
 *   @Builder 只带值参;@Prop 读 length/trim 前守卫。全局配置语义在选择页与完成页明示(与 Windows 同)。
 */
import { AppStore } from '../model/AppStore'
import { Th } from '../theme/Theme'
import { t, Locale } from '../model/I18n'
import { pasteboard } from '@kit.BasicServicesKit'
import { MotionSpinner } from '../components/MotionSpinner'
import { LucideIcon } from '../components/LucideIcon'
import { ApiClient } from '../net/ApiClient'
import { guardState } from '../model/Guards'
import { saveProviderThenSelect, providerSavedHint, ProviderInput, SavedHintStrings } from '../model/ModelRoute'
import { parseProviderRows } from '../model/SettingsBiz'
import { ProviderSetup, dispatchSetup, setupState } from '../components/ProviderSetup'
import { evReset, providerInputOf } from '../model/ProviderPresets'
import {
  WizardPage, SelectPick, RemoteMode, DetectPick, PAGE_ORDER, STEP_KEYS, ADVANCE_GUARD_MS, DETECT_HOLD_MS,
  INSTALL_DONE_HOLD_MS, CONFIG_SKIP_HOLD_MS, COPIED_HOLD_MS, POLL_INTERVAL_MS, POLL_MAX,
  pageIndex, stepState, backTarget, backDisabled, routeSelect, configModeFor, configCanSkip, tokenToPersist,
  DEFAULT_DETECT_PICK, confirmDetect, detectEntry
} from '../model/FirstRun'

@Component
export struct Wizard {
  @StorageProp('themeRev') themeRev: number = 0
  /** FIX-4 主题取值出口:方法体内读 this.themeRev → ArkUI 登记依赖;themeRev 变 → 重算。getter 出口本平台冷启动即崩。 */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }
  @StorageProp('localeRev') @Watch('onLocaleRev') localeRev: number = 0   // 语言(localeRev 变 → 重读 store.locale; 调试通道 saveLocale 可能晚于 aboutToAppear)
  /** 调试钩子(aa start --ps hmhWizard hold|miss):hold = 自动跳页停住、安装页轮询只计数不探测;miss = 检测强制未命中。正式路径为空串。 */
  @StorageProp('wizDebug') wizDebug: string = ''
  @State page: WizardPage = 'welcome'
  @State detected: boolean = false            // 检测结果(127.0.0.1:7788 可达)
  @State detectVer: string = ''
  @State detectChoice: DetectPick = DEFAULT_DETECT_PICK   // FIX-16 检测页单选(Windows detectChoice 初值 use)
  @State pick: SelectPick = 'install'         // 选择页选中
  @State mode: RemoteMode = 'local'           // 配置页模式
  @State polling: boolean = false
  @State pollCount: number = 0
  @State ready: boolean = false               // 安装页:服务就绪
  @State copied: boolean = false
  // 配置页表单(远程模式的地址 / 令牌;本机模式的表单在 ProviderSetup 组件里, 状态存 AppStorage)
  @State fRemote: string = ''
  @State fToken: string = ''
  @State formHint: string = ''
  @State saving: boolean = false
  /** LOC-F3m(Windows SetupWizard.tsx L35 providersReady 三个值):本机模式进配置页之后 —— 还在查(known=false)/ 已有可用密钥(ready=true, 片刻后进完成页)/ 要配置(两个都 false) */
  @State providersKnown: boolean = false
  @State providersReady: boolean = false
  /** 配置组件的状态改了(密钥填够了、模型选好了)→ 底部「保存并继续」能不能点要跟着变 */
  @StorageProp('providerSetupRev') setupRev: number = 0
  /** LOC-F2a(Windows SetupWizard.tsx L313): 保存过 Provider 才有的一句结果, 完成页显示在「默认使用…」上方; 跳过配置进来 = 空串(不渲染) */
  @State savedLine: string = ''
  private store: AppStore = AppStore.get()
  private pollTimer: number = -1
  private holdTimer: number = -1
  private lastAdvance: number = 0
  private alive: boolean = true
  // 单机闭环(2026-10-31):应用与内核全部在本机完成;命令自动探测下载目录真实路径(文件管理器与终端路径不同)。
  private readonly PC_CMD = 'D=$(ls /storage/media/100/local/files/Docs/Download/hmh-offline-bundle.tar.gz 2>/dev/null || ls ~/Download/hmh-offline-bundle.tar.gz 2>/dev/null); cd /data/local/tmp && busybox tar xzf "$D" && sh hmh-bundle/install.sh'

  @State locale: string = 'zh'

  // 语言: 直接读 this.locale(与 SettingsPage/Index 同模式)。曾用 private get zh() 转一道 → 实机 aboutToAppear 读到 zh 但渲染停在英文(ArkUI 不收集 getter 内的状态读取), 勿回退。
  private L(key: string): string {
    return t(key, this.locale === 'en' ? 'en' : 'zh')
  }

  aboutToAppear(): void {
    this.locale = AppStorage.get<string>('locale') ?? this.store.locale
  }

  private onLocaleRev(): void {
    this.locale = AppStorage.get<string>('locale') ?? this.store.locale
  }

  aboutToDisappear(): void {
    this.alive = false
    this.stopPoll()
    this.clearHold()
  }

  private clearHold(): void {
    if (this.holdTimer >= 0) {
      clearTimeout(this.holdTimer)
      this.holdTimer = -1
    }
  }

  /** 延时跳页(页面已离开 / 组件已销毁则不跳) */
  private hold(ms: number, from: WizardPage, to: WizardPage): void {
    if (this.wizDebug === 'hold') {
      return
    }
    this.clearHold()
    this.holdTimer = setTimeout(() => {
      this.holdTimer = -1
      if (this.alive && this.page === from) {
        this.go(to)
      }
    }, ms) as number
  }

  private go(p: WizardPage): void {
    if (this.page === 'install' && p !== 'install') {
      this.stopPoll()
    }
    this.page = p
    if (p === 'detect') {
      this.runDetect()
    } else if (p === 'config') {
      this.enterConfig()
    }
  }

  private back(): void {
    const tPage = backTarget(this.page, this.detected)
    if (tPage !== null && !backDisabled(this.page)) {
      this.go(tPage)
    }
  }

  /** 防连点:300ms 内只更新选中,不二次前进(Windows advanceGuard)。 */
  private advanceGuard(): boolean {
    const now = Date.now()
    if (now - this.lastAdvance < ADVANCE_GUARD_MS) {
      return false
    }
    this.lastAdvance = now
    return true
  }

  private close(): void {
    this.stopPoll()
    this.clearHold()
    AppStorage.setOrCreate('wizardOpen', false)
    this.store.markWizardDone()
    // LOC-F3m(Windows App.tsx L1134-1135 向导关闭时清表单):密钥不留在内存里的表单上
    dispatchSetup(evReset())
  }

  /* ---- 检测页:进入即探本机内核(与 Bootstrap.probeLocalWeb 同源);结果停留 700ms 可读后自动跳 ---- */
  private runDetect(): void {
    this.detected = false
    this.detectVer = ''
    this.probeLocalVer().then((ver: string) => {
      if (!this.alive || this.page !== 'detect') {
        return
      }
      this.finishDetect(ver !== '' && this.wizDebug !== 'miss', ver)
    }, (e: Object) => {
      // 本机 7788 不可达(设备实证: 内核在宿主而非本机)→ 未检测到, 同样停留 700ms 后进「选择」; 原先无 catch 会永远停在「正在检测…」
      if (!this.alive || this.page !== 'detect') {
        return
      }
      console.info('[HMH] wizard detect: local kernel unreachable ' + JSON.stringify(e).slice(0, 120))
      this.finishDetect(false, '')
    })
  }

  /** FIX-16(Windows 1:1): 检测到 → 停在检测页(两行结果框 + 单选 + 下一步);未检测到 → 700ms 后进选择页。 */
  private finishDetect(ok: boolean, ver: string): void {
    this.detected = ok
    this.detectVer = ver
    if (!ok) {
      this.detectChoice = DEFAULT_DETECT_PICK
      this.hold(DETECT_HOLD_MS, 'detect', 'select')
    }
  }

  /** 本机内核探测(127.0.0.1:7788 无 token;与 Bootstrap.probeLocalWeb 同一条请求)。可达 → 返回 daemonVersion(可能为空串),不可达 → reject。 */
  private probeLocalVer(): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const api = new ApiClient('http://127.0.0.1:7788', '')
      api.getJson<Object>('/api/state').then((st: Object) => {
        const g = guardState(st)
        resolve(g !== null && typeof g.daemonVersion === 'string' ? g.daemonVersion : '')
      }).catch((e: Object) => reject(e))
    })
  }

  /* ---- 选择页:点选项 = 选中并自动前进 ---- */
  private pickSelect(v: SelectPick): void {
    if (this.advanceGuard()) {
      this.confirmSelect(v)
    } else {
      this.pick = v
    }
  }

  private confirmSelect(v: SelectPick): void {
    this.pick = v
    this.mode = configModeFor(v)
    const to = routeSelect(v)
    if (to === 'install') {
      this.ready = false
      this.go('install')
      this.startPoll()
    } else if (to === 'config') {
      this.go('config')
    } else {
      this.demoNow()
    }
  }

  private demoNow(): void {
    // FIX-14: 进演示模式走 store(内存开关 + 假宿主上线 + demoMode 发布), 不覆盖用户保存的真实地址 / 令牌
    this.store.enterDemo()
    this.close()
  }

  /* ---- 安装页:自动等待本机服务就绪(既有行为,不回退);就绪 → 配置 ---- */
  private startPoll(): void {
    // 先清旧定时器再置状态(2026-10-31 实测:旧序会把 polling 清回 false)
    this.stopPoll()
    this.polling = true
    this.pollCount = 0
    this.pollTimer = setInterval(() => {
      this.pollCount++
      if (this.wizDebug === 'hold') {
        return
      }
      this.probeLocalVer().then((ver: string) => {
        this.stopPoll()
        this.ready = true
        this.adoptLocalKernel(ver, () => { this.hold(INSTALL_DONE_HOLD_MS, 'install', 'config') })
      }).catch(() => {
        if (this.pollCount >= POLL_MAX) {
          this.stopPoll()
        }
      })
    }, POLL_INTERVAL_MS) as number
  }

  /** 安装页就绪 / 检测页「使用它」共用(Windows: install 完成只 go('config');深开鸿需要 baseUrl 指向本机内核才能连接 →
   *  仅当尚未配置地址时才写 127.0.0.1:7788;令牌一律保留已存(FIX-13, 原 saveConfig(url,'') 把已存令牌覆盖成空 → 403))。
   *  写完立即连接,然后执行 next。 */
  private adoptLocalKernel(ver: string, next: () => void): void {
    this.detected = true
    if (ver !== '') {
      this.detectVer = ver
    }
    const url = detectEntry()
    const tok = tokenToPersist('', this.store.token)
    const write: Promise<void> = url === this.store.baseUrl && tok === this.store.token
      ? Promise.resolve() : this.store.saveConfig(url, tok)
    write.then(() => {
      this.store.markLocalKernelSeen()
      this.store.resumeActive()
      next()
    }).catch(() => {
      next()
    })
  }

  /* ---- 检测页(Windows pickDetect / confirmDetect): 点选项 = 选中并自动前进(300ms 防连点);「下一步」= 按当前选中前进 ---- */
  private pickDetect(v: DetectPick): void {
    if (this.advanceGuard()) {
      this.confirmDetectAction(v)
    } else {
      this.detectChoice = v
    }
  }

  private confirmDetectAction(v: DetectPick): void {
    this.detectChoice = v
    const to = confirmDetect(v)
    if (to === 'config') {
      // 「使用它」= 安装页就绪同一路径: 地址指向本机内核、令牌保留、立即连接 → 配置页(本机模式)
      this.mode = 'local'
      this.adoptLocalKernel(this.detectVer, () => { this.go('config') })
    } else {
      // 「仍要下载新版」→ 选择页
      this.pick = 'install'
      this.go('select')
    }
  }

  private stopPoll(): void {
    if (this.pollTimer >= 0) {
      clearInterval(this.pollTimer)
      this.pollTimer = -1
    }
    this.polling = false
  }

  private copyCmd(): void {
    try {
      const data = pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, this.PC_CMD)
      pasteboard.getSystemPasteboard().setData(data)
      this.copied = true
      setTimeout(() => { this.copied = false }, COPIED_HOLD_MS)
    } catch (e) {
      // 剪贴板不可用时静默(用户可手抄命令)
    }
  }

  /* ---- 配置页:已有可用配置 → 自动跳完成(Windows providersReady) ---- */
  // OKEY5:配置组件第一次摆出来、里面什么都没选时, 组件自己默认选中第一张免费卡片(components/ProviderSetup.ets 的 ensureDefaultPick,
  //   在 aboutToAppear 里调)—— 向导的配置页、设置页「添加模型服务」、一个服务商都没有, 三个入口同一个规矩, 这里不再各写一份
  private enterConfig(): void {
    this.formHint = ''
    if (this.mode === 'remote') {
      if (configCanSkip(false, 'remote', this.fRemote)) {
        this.hold(CONFIG_SKIP_HOLD_MS, 'config', 'done')
      }
      return
    }
    // 本机模式(Windows SetupWizard.tsx L107-121):查 providers 的那一下显示「加载中…」;已有可用密钥 → 片刻后进完成页;没有 → 出配置组件。
    //   未连上内核(非演示且 baseUrl 为空)→ 不查、直接出配置组件(保存时会报连不上);演示模式照常走 api()
    this.providersKnown = false
    this.providersReady = false
    if (this.store.baseUrl === '' && !this.store.isDemo()) {
      this.providersKnown = true
      return
    }
    this.store.api().getJson<Object>('/api/state').then((st: Object) => {
      if (!this.alive || this.page !== 'config') {
        return
      }
      const g = guardState(st)
      const detail = g !== null && g.providersDetail !== undefined ? g.providersDetail : null
      const rows = parseProviderRows(detail)
      const has = rows.some((r) => r.hasKey === true)
      this.providersKnown = true
      this.providersReady = configCanSkip(has, 'local', '')
      if (this.providersReady) {
        this.hold(CONFIG_SKIP_HOLD_MS, 'config', 'done')
      }
    }).catch(() => {
      // 没读到状态:不卡在「加载中」, 照常出配置组件(Windows 那边这一支会一直等下去;如实登记)
      if (!this.alive || this.page !== 'config') {
        return
      }
      this.providersKnown = true
      this.providersReady = false
    })
  }

  /** 保存配置组件里的四项(Windows SetupWizard.tsx L135-149 saveProvider):名称 / 接口地址 / 模型有空的 = 还不能保存;
   *  apiKey 空 = 不传字段 = 保留已存密钥。成功 → 一句结果、清表单、重读主界面状态、进完成页。 */
  private async saveProvider(): Promise<void> {
    if (this.saving) {
      return
    }
    const input = providerInputOf(setupState())
    if (input === null) {
      this.formHint = this.L('set.required')
      return
    }
    this.saving = true
    // LOC-F2a(Windows SetupWizard.tsx L130-141): 保存 → 读状态 → 此前没有可用对话模型才选用(与设置页同一条流程)
    const res = await saveProviderThenSelect(this.store.api(), { name: input.name, baseUrl: input.baseUrl, model: input.model, apiKey: input.apiKey })
    if (!res.ok) {
      this.formHint = this.L('set.saveFailed').replace('{e}', res.error)
      this.saving = false
      return
    }
    const S: SavedHintStrings = {
      savedAndSelected: this.L('set.savedAndSelected'), saved: this.L('set.saved'),
      modelKept: this.L('set.modelKept'), savedSelectFailed: this.L('set.savedSelectFailed')
    }
    this.savedLine = providerSavedHint(res, S)
    // 表单清空(密钥不留在内存里的表单上), 与设置页保存后的做法一致(Windows dispatchProviderSetup({ type: 'reset' }))
    dispatchSetup(evReset())
    // 先让主界面重读一次状态(顶栏模型按钮 / 输入区提示即时吃到新路由), 再进完成页(Windows onProviderSaved → refreshProviders)
    await this.refreshMainState()
    this.go('done')
    this.saving = false
  }

  /** 主界面状态重读: /api/state → AppStore.adoptServerState(与 DockPane.refreshState 同路径; 发布 providerCount / currentModel / modelKnown)。
   *  读不到不拦流程(保存本身已成功)。 */
  private async refreshMainState(): Promise<void> {
    try {
      const resp = await this.store.api().getJson<Object>('/api/state')
      const guarded = guardState(resp as Object)
      if (guarded !== null) {
        this.store.adoptServerState(guarded)
      }
    } catch (e) {
      // 内核不可达: 不拦(保存已成功), 主界面下次读状态时自会刷新
    }
  }

  /** 远程模式保存:写配置 → 立即连接(与 bootstrap 同路径)→ 完成 */
  private async saveRemote(): Promise<void> {
    if (this.saving) {
      return
    }
    if (this.fRemote.trim() === '') {
      this.formHint = (this.locale !== 'en') ? '请先填写服务器地址' : 'Enter the server address first'
      return
    }
    this.saving = true
    // FIX-13: 令牌框留空 = 保留本机已存令牌(与设置 Provider 表单「API Key(留空=保留已存密钥)」同一规则;
    //   原 saveConfig(fRemote, '') 会把已存令牌覆盖成空 → 403。要清除令牌去设置「内核」页。)
    await this.store.saveConfig(this.fRemote, tokenToPersist(this.fToken, this.store.token))
    this.store.resumeActive()
    this.saving = false
    this.go('done')
  }

  /** 配置页「保存并继续」现在能不能点:配置组件的四项填全了(providerInputOf !== null)。
   *  带一个 rev 进来不是为了用它算什么 —— 调用处传的是 this.setupRev(@StorageProp), 在属性的表达式里读它, 那个属性才对
   *  「配置组件派发过」有依赖、才会重算(表单状态本身在 AppStorage 里, setupState() 是普通函数, 读它不产生依赖)。 */
  private setupSavable(rev: number): boolean {
    return rev >= 0 && providerInputOf(setupState()) !== null
  }

  private saveConfigPage(): void {
    if (this.mode === 'remote') {
      void this.saveRemote()
    } else {
      void this.saveProvider()
    }
  }

  /* ================= 渲染 ================= */

  build() {
    Stack({ alignContent: Alignment.Center }) {
      // 遮罩:只压暗、不模糊(Windows wizard.css L1「L4 浮层:不透明 + 窗口级阴影;遮罩不做模糊」;FIX-13 去掉 backdropBlur)
      Column()
        .width('100%')
        .height('100%')
        .backgroundColor(this.tc(Th.c.bgScrimStrong))
        // FIX-34(Windows SetupWizard.tsx L216 .wizard-overlay 无 onClick):点遮罩不关闭向导, 原遮罩 onClick 已去掉。

      // overlay 内容区(Windows .wizard-overlay padding 10px 12px;FIX-34):内层 Stack 带 padding,
      //   卡片 max-width/max-height 100% = 窗口宽−24 / 窗口高−20;内容自适应时在其中居中。
      Stack({ alignContent: Alignment.Center }) {
      // 卡(Windows .wizard-card: 620 宽 · r14 · padding 28/32/20 · gap 14 · shadow-lg;overflow-y auto = 整卡滚动)
      Scroll() {
      Column({ space: 14 }) {
        // 品牌块 56 r14 蓝紫渐变 + 28px 白色六边形(Windows .wizard-brand + SetupWizard.tsx L218 <Icon name="hexagon">;CSS .hmh-icon 28px)
        Column() {
          LucideIcon({ name: 'hexagon', side: 28, color: this.tc(Th.c.onAccent) })
        }
          .width(56)
          .height(56)
          .borderRadius(14)
          .linearGradient({ angle: 135, colors: [[this.tc(Th.c.accent), 0], [this.tc(Th.c.purple), 1]] })
          .justifyContent(FlexAlign.Center)
          .alignItems(HorizontalAlign.Center)
          .opacity(this.themeRev >= 0 ? 1 : 1)

        // 步骤条:6 圆点(当前 accent / 已过 secondary / 未到 fill-primary)
        // FIX-35: 不用 Row space —— 零高度的尾巴组件也会吃掉一个间隔, 整行多 6px 后居中偏左 2px。
        // 改为每点 margin right 6(末点 0): 六点总宽 66, 与 Windows .wizard-steps(gap 6)一致。
        Row() {
          ForEach([0, 1, 2, 3, 4, 5], (i: number) => {
            Column()
              .width(6)
              .height(6)
              .borderRadius(3)
              .linearGradient(Th.solid(this.tc(this.stepColor(i))))
              .margin({ right: i === 5 ? 0 : 6 })
              .accessibilityText(this.L(STEP_KEYS[i]))
          }, (i: number) => `s${i}-${this.page}`)
        }
        .width('100%')
        .justifyContent(FlexAlign.Center)

        // 页内容(依赖 @State → 直接写在 build 里)
        if (this.page === 'welcome') {
          this.welcomeBody()
        } else if (this.page === 'detect') {
          this.detectBody()
        } else if (this.page === 'select') {
          this.selectBody()
        } else if (this.page === 'install') {
          this.installBody()
        } else if (this.page === 'config') {
          this.configBody()
        } else {
          this.doneBody()
        }

        // 底部操作条(Windows .wizard-footer:顶部发丝线;padding-top 14;左 = 上一步/取消/跳过;右 = 次要 + prominent)
        //   FIX-31(Windows WizardSteps.tsx WizardBack + app.css .btn 1:1): .btn = min-h 28 · pad 0 12 · gap 6 · r8;
        //   .wizard-footer-side gap 2 + margin-left -10; .wizard-actions gap 8;「‹ 上一步」= 12px chevron-left + 文字, 图标 margin -4/-2。
        //   直接写在 build() 里(backDisabled/pick 随 @State 变;无参 @Builder 不重跑)。
        Row() {
          if (this.page !== 'done') {
            Row({ space: 2 }) {
              // 上一步(.btn.ghost.wizard-back;welcome/install 禁用 = 只降透明度 .4, 颜色不变 —— Windows app.css L78 .btn:disabled{opacity:.4})
              Row({ space: 6 }) {
                LucideIcon({ name: 'chevron-left', side: 12, color: this.tc(Th.c.label) })
                  .margin({ left: -4, right: -2 })
                Text(this.L('wiz.back'))
                  .fontSize(13)
                  .fontColor(this.tc(Th.c.label))
              }
              .constraintSize({ minHeight: 28 })
              .padding({ left: 12, right: 12 })
              .borderRadius(8)
              .opacity(backDisabled(this.page) ? 0.4 : 1)
              .onClick(() => this.back())
              // 取消(.btn.ghost)
              Text(this.L('wiz.cancel'))
                .fontSize(13)
                .fontColor(this.tc(Th.c.label))
                .constraintSize({ minHeight: 28 })
                .padding({ left: 12, right: 12 })
                .borderRadius(8)
                .onClick(() => this.close())
              if (this.page === 'config' && this.mode === 'local' && this.providersKnown && !this.providersReady) {
                // 跳过(Windows L205: providersReady=false 时显示;.btn.ghost)
                Text(this.L('wiz.skipConfig'))
                  .fontSize(13)
                  .fontColor(this.tc(Th.c.label))
                  .constraintSize({ minHeight: 28 })
                  .padding({ left: 12, right: 12 })
                  .borderRadius(8)
                  .onClick(() => this.go('done'))
              }
            }
            .margin({ left: -10 })
          }
          Blank()
          // 右侧:次要(.btn bordered) + prominent(.btn.primary)
          Row({ space: 8 }) {
          if (this.page === 'welcome') {
            Text(this.L('wiz.demoFirst'))
              .fontSize(13)
              .fontColor(this.tc(Th.c.label))
              .constraintSize({ minHeight: 28 })
              .padding({ left: 12, right: 12 })
              .borderRadius(8)
              .border({ width: 1, color: this.tc(Th.c.stroke) })
              .onClick(() => this.demoNow())
            this.primaryBtn(this.L('wiz.start'), () => this.go('detect'))
          } else if (this.page === 'select') {
            this.primaryBtn(this.L('wiz.startInstall'), () => this.confirmSelect(this.pick))
          } else if (this.page === 'detect' && this.detected) {
            // FIX-16(Windows SetupWizard.tsx L199-200): 检测到 → 右下「下一步」= 按当前选中前进
            this.primaryBtn(this.L('wiz.next'), () => this.confirmDetectAction(this.detectChoice))
          } else if (this.page === 'install' && this.polling) {
            Text(this.L('wiz.stopWait'))
              .fontSize(13)
              .fontColor(this.tc(Th.c.label))
              .constraintSize({ minHeight: 28 })
              .padding({ left: 12, right: 12 })
              .borderRadius(8)
              .border({ width: 1, color: this.tc(Th.c.stroke) })
              .onClick(() => this.stopPoll())
          } else if (this.page === 'install' && !this.polling) {
            this.primaryBtn(this.L('wiz.startWait'), () => this.startPoll())
          } else if (this.page === 'config' && this.mode === 'remote') {
            this.primaryBtn(this.L('wiz.saveAndContinue'), () => this.saveConfigPage())
          } else if (this.page === 'config') {
            // LOC-F3m(Windows SetupWizard.tsx L224-226):本机模式的「保存并继续」只在要配置的时候出现(还在查 / 已有可用密钥时不画),
            //   表单没填全之前是灰的(点了不动;Windows .btn:disabled, app.css L78)。
            //   直接写在 build() 里, 不走 primaryBtn:能不能点要跟着配置组件的状态走(它在 AppStorage 里) ——
            //   不透明度这一行读一下 this.setupRev(@StorageProp, 配置组件每派发一次加一)才有依赖、才会重算。
            //   教训(取证机实测):第一版写成「builder 的第三个值参 = providerInputOf(…) !== null」, 那个式子没有任何状态依赖,
            //   if 条件又一直是真、分支不重建 → 表单填完了钮还是灰的、点了不动。
            if (this.providersKnown && !this.providersReady) {
              Text(this.L('wiz.saveAndContinue'))
                .fontSize(13)
                .fontWeight(FontWeight.Medium)
                // 不能点 = 与禁用的描边钮同一个样子(Windows .btn.primary:disabled; POL1b):去掉强调色底, 不靠降透明度
                .fontColor(this.tc(this.setupSavable(this.setupRev) ? Th.c.onAccent : Th.c.label))
                .constraintSize({ minHeight: 28 })
                .padding({ left: 12, right: 12 })
                .borderRadius(8)
                .linearGradient(Th.solid(this.tc(this.setupSavable(this.setupRev) ? Th.c.accent : Th.c.bgElevated)))
                .border({ width: this.setupSavable(this.setupRev) ? 0 : 1, color: this.tc(Th.c.stroke) })
                .onClick(() => {
                  if (this.setupSavable(this.setupRev)) {
                    this.saveConfigPage()
                  }
                })
            }
          } else if (this.page === 'done') {
            this.primaryBtn(this.L('wiz.begin'), () => this.close())
          }
          }
          .alignItems(VerticalAlign.Center)
        }
        .width('100%')
        .padding({ top: 14 })
        .border({ width: { top: 0.5 }, color: this.tc(Th.c.separator) })
        .alignItems(VerticalAlign.Center)
      }
      .width('100%')
      .padding({ left: 32, right: 32, top: 28, bottom: 20 })
      }
      .width(620)
      .constraintSize({ maxWidth: '100%', maxHeight: '100%' })
      .backgroundColor(this.tc(Th.c.bgElevated))
      .borderRadius(14)
      .shadow({ radius: 40, color: '#33000000', offsetY: 16 })
      .scrollable(ScrollDirection.Vertical)
      .scrollBar(BarState.Off)
      .edgeEffect(EdgeEffect.None)
      .clip(true)
      .opacity(this.themeRev >= 0 ? 1 : 1)
      .id('p-wizard')   // O3-13 parity: 向导面板
      }
      .width('100%')
      .height('100%')
      .padding({ left: 12, right: 12, top: 10, bottom: 10 })
    }
    .width('100%')
    .height('100%')
  }

  private stepColor(i: number): string {
    const s = stepState(i, pageIndex(this.page))
    if (s === 'on') {
      return Th.c.accent
    }
    return s === 'past' ? Th.c.label2 : Th.c.fillPrimary
  }

  /** primary 钮(Windows .btn.primary: accent 实底 · onAccent · medium · min-h 28 · pad 0 12 · r8) */
  @Builder
  primaryBtn(label: string, onTap: () => void) {
    Text(label)
      .fontSize(13)
      .fontWeight(FontWeight.Medium)
      .fontColor(this.tc(Th.c.onAccent))
      .constraintSize({ minHeight: 28 })
      .padding({ left: 12, right: 12 })
      .borderRadius(8)
      .linearGradient(Th.solid(this.tc(Th.c.accent)))
      .onClick(() => onTap())
  }

  /** 页标题(Windows .wizard-title:title-1 居中;lead = large-title)。
   *  FIX-34(tokens.css L20/L22):large-title = 400 26px/32px,title-1 = 400 22px/26px —— 两档都是常规字重。 */
  @Builder
  pageTitle(label: string, lead: boolean) {
    Text(label)
      .fontSize(lead ? 26 : 22)
      .lineHeight(lead ? 32 : 26)
      .fontWeight(FontWeight.Normal)
      .fontColor(this.tc(Th.c.label))
      .textAlign(TextAlign.Center)
      .width('100%')
      .id('pr-heading')   // FIX-22: 只用于结构导出(Windows .wizard-title 是 <h2> = heading), 不改可见界面
  }

  /** 说明文字(Windows .wizard-text:body · 居中 · secondary · max-width 480 + margin auto;FIX-31 量: W[344,372,473,37]) */
  @Builder
  pageText(label: string) {
    Row() {
      Text(label)
        .fontSize(13)
        .lineHeight(21)
        .fontColor(this.tc(Th.c.label2))
        .textAlign(TextAlign.Center)
        .constraintSize({ maxWidth: 480 })
    }
    .width('100%')
    .justifyContent(FlexAlign.Center)
  }

  /** 分组说明条(Windows .wizard-note:callout · grouped 底 · r8) */
  @Builder
  noteBox(label: string) {
    Text(label)
      .fontSize(12)
      .lineHeight(18)
      .fontColor(this.tc(Th.c.label2))
      .padding({ left: 12, right: 12, top: 8, bottom: 8 })
      .borderRadius(8)
      .backgroundColor(this.tc(Th.c.bgGrouped))
      .width('100%')
  }

  /* ---- 欢迎 ---- */
  @Builder
  welcomeBody() {
    Column({ space: 12 }) {
      this.pageTitle(this.L('wiz.welcomeTitle'), true)
      this.pageText(this.L('wiz.welcomeText'))
    }
    .width('100%')
  }

  /* ---- 检测(FIX-16, Windows 1:1): 未检测到 = 转圈(700ms 后进选择页);检测到 = 停留:两行结果框 + 两单选 + 下一步 ---- */
  @Builder
  detectBody() {
    Column({ space: 12 }) {
      this.pageTitle(this.L('wiz.stepDetect'), false)
      if (!this.detected) {
        Row({ space: 8 }) {
          MotionSpinner({ side: 14, color: this.tc(Th.c.label2) })
          Text(this.L('wiz.detecting'))
            .fontSize(13)
            .fontColor(this.tc(Th.c.label2))
        }
      } else {
        // 结果框两行(Windows .wizard-detect-found): 标题 + 「默认共享使用它(推荐) · <入口>」
        Column({ space: 4 }) {
          Text(this.L('wiz.detectFound').replace('{v}', this.detectVer !== '' ? 'v' + this.detectVer : ''))
            .fontSize(13)
            .fontWeight(FontWeight.Medium)
            .fontColor(this.tc(Th.c.label))
          Text(this.L('wiz.detectFoundNote') + ' · ' + detectEntry())
            .fontSize(12)
            .fontColor(this.tc(Th.c.label2))
        }
        .padding({ left: 14, right: 14, top: 12, bottom: 12 })
        .borderRadius(10)
        .backgroundColor(this.tc(Th.c.bgGrouped))
        .width('100%')
        .alignItems(HorizontalAlign.Start)
        // 两个单选行(Windows useDetected / downloadNew;深开鸿无内置内核, 不列 bundled)
        Column({ space: 6 }) {
          this.detectOptRow('use', this.L('wiz.useDetected'))
          this.detectOptRow('new', this.L('wiz.downloadNew'))
        }
        .width('100%')
      }
    }
    .width('100%')
  }

  /** 检测页单选行(与选择页 optRow 同样式;无说明行) */
  @Builder
  detectOptRow(key: DetectPick, title: string) {
    Row({ space: 10 }) {
      Column()
        .width(14)
        .height(14)
        .borderRadius(7)
        .linearGradient(Th.solid(this.tc(this.detectChoice === key ? Th.c.accent : Th.c.fillSecondary)))
        .border({ width: this.detectChoice === key ? 0 : 1, color: this.tc(Th.c.stroke) })
      Text(title)
        .fontSize(13)
        .fontWeight(FontWeight.Medium)
        .fontColor(this.tc(Th.c.label))
        .layoutWeight(1)
    }
    .width('100%')
    .constraintSize({ minHeight: 44 })
    .padding({ left: 14, right: 14, top: 10, bottom: 10 })
    .borderRadius(10)
    .backgroundColor(this.tc(Th.c.bgGrouped))
    .border({ width: 1, color: this.tc(this.detectChoice === key ? Th.c.accent : Th.c.stroke) })
    .alignItems(VerticalAlign.Center)
    .onClick(() => this.pickDetect(key))
  }

  /* ---- 选择:三个单选行 + 全局配置注 ---- */
  @Builder
  selectBody() {
    Column({ space: 12 }) {
      this.pageTitle(this.L('wiz.selectTitle'), false)
      Column({ space: 6 }) {
        // ① 在本机安装(推荐)
        this.optRow('install', this.L('wiz.optInstall'), this.L('wiz.optInstallNote'))
        // ② 连接电脑(远程)
        this.optRow('remote', this.L('wiz.optRemote'), this.L('wiz.optRemoteNote'))
        // ③ 跳过(演示)
        this.optRow('demo', this.L('wiz.optDemo'), this.L('wiz.optDemoNote'))
      }
      .width('100%')
      .id('pr-group-wiz.select')   // O3-15 parity: Windows <div role="group" aria-label=选择运行时>; 不改可见界面
      this.noteBox(this.L('wiz.globalHomeNote'))
    }
    .width('100%')
  }

  /** 选项行(Windows .wizard-opt:minH 44 · r10 · grouped 底 + 发丝;选中 accent 描边 + 单选圆实心白点) */
  @Builder
  optRow(key: SelectPick, title: string, note: string) {
    Row({ space: 10 }) {
      Column()
        .width(14)
        .height(14)
        .borderRadius(7)
        .linearGradient(Th.solid(this.tc(this.pick === key ? Th.c.accent : Th.c.fillSecondary)))
        .border({ width: this.pick === key ? 0 : 1, color: this.tc(Th.c.stroke) })
      Column({ space: 2 }) {
        Text(title)
          .fontSize(13)
          .fontWeight(FontWeight.Medium)
          .fontColor(this.tc(Th.c.label))
        Text(note)
          .fontSize(12)
          .lineHeight(18)
          .fontColor(this.tc(Th.c.label2))
      }
      .layoutWeight(1)
      .alignItems(HorizontalAlign.Start)
    }
    .width('100%')
    .constraintSize({ minHeight: 44 })
    .padding({ left: 14, right: 14, top: 10, bottom: 10 })
    .borderRadius(10)
    .backgroundColor(this.tc(Th.c.bgGrouped))
    .border({ width: 1, color: this.tc(this.pick === key ? Th.c.accent : Th.c.stroke) })
    .alignItems(VerticalAlign.Top)
    .onClick(() => this.pickSelect(key))
  }

  /* ---- 安装:说明 + 命令 + 复制 + 进度态 ---- */
  @Builder
  installBody() {
    // FIX-34: 正文不再包独立滚动容器并 layoutWeight 撑满(它把卡片撑到上限);滚动统一在卡片上。
    Column({ space: 12 }) {
        this.pageTitle(this.ready ? this.L('wiz.installDone') : this.L('wiz.installing'), false)
        this.pageText(this.L('wiz.installIntro'))
        Row({ space: 8 }) {
          Text(this.PC_CMD)
            .fontSize(10)
            .fontColor(this.tc(Th.c.accentText))
            .layoutWeight(1)
            .maxLines(4)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
          Text(this.copied ? this.L('wiz.copied') : this.L('wiz.copy'))
            .fontSize(11)
            .fontColor(this.tc(Th.c.onAccent))
            .padding({ left: 10, right: 10, top: 6, bottom: 6 })
            .borderRadius(6)
            .linearGradient(Th.solid(this.tc(this.copied ? Th.c.green : Th.c.accent)))
            .onClick(() => this.copyCmd())
        }
        .padding(10)
        .borderRadius(8)
        .backgroundColor(this.tc(Th.c.bgGrouped))
        .width('100%')
        .alignItems(VerticalAlign.Top)
        this.pageText(this.L('wiz.installDoes'))
        // 进度态:等待 N/60 + 停止等待
        if (this.polling || this.ready) {
          Row({ space: 8 }) {
            if (this.polling) {
              MotionSpinner({ side: 16, color: this.tc(Th.c.accent) })
            }
            Text(this.ready ? this.L('wiz.installDone') : this.L('wiz.polling').replace('{n}', `${this.pollCount}`))
              .fontSize(12)
              .fontColor(this.tc(Th.c.label2))
            Blank()
          }
          .width('100%')
        }
      }
      .width('100%')
  }

  /* ---- 配置:本机模式 = ProviderSetup 组件(紧凑布局;Windows SetupWizard.tsx L300-312) / 远程地址+令牌 ---- */
  @Builder
  configBody() {
    // FIX-34: 同 installBody, 正文不再单独滚动。
    Column({ space: 12 }) {
        this.pageTitle(this.mode === 'remote' ? this.L('wiz.remoteTitle') : this.L('wiz.configTitle'), false)
        this.noteBox(this.mode === 'remote' ? this.L('wiz.remoteNote') : this.L('wiz.configNote'))
        if (this.mode === 'remote') {
          Column({ space: 8 }) {
            TextInput({ text: this.fRemote, placeholder: this.L('wiz.phRemoteUrl') })
              .height(28)
              .padding({ top: 0, bottom: 0, left: 16, right: 16 })   // LOC-F3p:上下显式写 0(省略时这个平台的默认值很大,高度不足 32 的输入框文字会被上下裁掉);横向保持原先的默认值
              .fontSize(13)
              .borderRadius(6)
              .backgroundColor(this.tc(Th.c.bgGroupedCell))
              .fontColor(this.tc(Th.c.label))
              .placeholderColor(this.tc(Th.c.label3))
              .onChange((v: string) => { this.fRemote = v })
            TextInput({ text: this.fToken, placeholder: this.L('wiz.phToken') })
              .height(28)
              .padding({ top: 0, bottom: 0, left: 16, right: 16 })   // LOC-F3p:上下显式写 0(省略时这个平台的默认值很大,高度不足 32 的输入框文字会被上下裁掉);横向保持原先的默认值
              .fontSize(13)
              .borderRadius(6)
              .backgroundColor(this.tc(Th.c.bgGroupedCell))
              .fontColor(this.tc(Th.c.label))
              .placeholderColor(this.tc(Th.c.label3))
              .onChange((v: string) => { this.fToken = v })
            Text(this.L('wiz.remoteShared'))
              .fontSize(12)
              .fontColor(this.tc(Th.c.label2))
            if (this.formHint !== '') {
              Text(this.formHint)
                .fontSize(12)
                .fontColor(this.tc(Th.c.redText))
            }
          }
          .padding(12)
          .borderRadius(10)
          .backgroundColor(this.tc(Th.c.bgGrouped))
          .width('100%')
          .alignItems(HorizontalAlign.Start)
        } else if (!this.providersKnown) {
          // LOC-F3m(Windows SetupWizard.tsx L304):还在查 providers → 一行「加载中…」
          this.pageText(this.L('dock.loading'))
        } else if (!this.providersReady) {
          // LOC-F3m(Windows SetupWizard.tsx L307-309):配置组件(紧凑布局), 保存钮在底部操作条;保存失败时的那一句 = wizard-note(role=status)
          ProviderSetup({ locale: this.locale, compact: true })
          if (this.formHint !== '') {
            this.noteBox(this.formHint)
          }
        }
      }
      .width('100%')
  }

  /* ---- 完成 ---- */
  @Builder
  doneBody() {
    Column({ space: 12 }) {
      this.pageTitle(this.L('wiz.doneTitle'), true)
      this.pageText(this.L('wiz.doneText'))
      // LOC-F2a(Windows SetupWizard.tsx L313 role=status): 保存过 Provider 才显示这一行(在「默认使用…」上方); 跳过配置进来不显示
      if (this.savedLine !== '') {
        this.noteBox(this.savedLine)
      }
      this.noteBox(this.L('wiz.globalHomeNote'))
    }
    .width('100%')
  }
}
