/**
 * v3 中栏 Workspace(topbar + stream + composer,1:1 复刻 .workspace)
 * 蓝本: topbar(host-dot●已连接 runtime|工作区 pill|模型▾|审批|⚙|中EN)
 *       stream(turn 卡: user 右对齐蓝底/assistant 卡/工具折叠卡/审批卡/交付物卡/turn-sum)
 *       composer(附件条/@/textarea/发送)
 * 逻辑全部复用 v2 SessionsPage chatBody(搬运)
 */
import { AppStore, StoreListener } from '../model/AppStore'
import { runStatusOf } from '../model/ToolbarBiz'
import { approvalOf, nextApproval, approvalAckOk } from '../model/Guards'
import { ChatState, TaskReq, SimpleSidReq, ApproveReq, ApprovalReq, StateObj, ProviderRow, ModelReq } from '../model/Types'
import { ApiError, toApiError } from '../net/ApiClient'
import { t, Locale } from '../model/I18n'
import { Th, Metrics, Motion } from '../theme/Theme'
import { relChipText, addAttachment, modelChipLabel, isCurrentProvider } from '../model/SettingsBiz'
import { Composer } from '../components/Composer'
import { LucideIcon } from '../components/LucideIcon'
import { StreamItemsView } from '../components/stream/StreamItemsView'
import { isQueuedReply } from '../model/RunFeedback'
import { StreamUnread } from '../components/stream/StreamUnread'
import { needsModelSetup } from '../model/ModelRoute'
import { toast } from '../components/Toast'
import { isLocalKernelUrl, pickDirectoryPath, pickFilePaths, addWorkspaceByPath, uploadPathsOf, wsNameOf } from '../model/PickDir'
import { lightsNewContent, resizeFollows, gapToBottom, isFarFromBottom } from '../model/StreamFollow'

@Component
export struct WorkspacePane {
  @Prop activeId: string
  @StorageProp('themeRev') themeRev: number = 0
  /** FIX-4: 主题取值出口(方法体内读 this.themeRev → ArkUI 运行时把该属性登记为依赖; themeRev 变 → 此处重算)。
   *  根节点的 .opacity(themeRev) 挂钩不会传给子节点; getter 出口在本平台冷启动即崩(TypeError)——一律方法出口。 */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }

  /** 没有当前会话(与输入框置灰的 noSession 同一条判定;Windows 的 activeSession === '')。
   *  写成方法而不是 getter: getter 在本平台冷启动即崩(见上面 tc 的注释)。 */
  private noSession(): boolean {
    return this.activeId === '' || typeof this.activeId !== 'string'
  }

  /** 会话流是空的(没有条目、没有流式文字、没有等待占位)= 该显示空状态。Windows ChatStream.tsx L181 的 empty。 */
  private streamEmpty(): boolean {
    return this.chat.items.length === 0 && !this.chat.streaming && this.chat.wait === null
  }
  @State chat: ChatState = AppStore.get().chat
  @State @Watch('onInputChanged') input: string = ''   // FIX-2c: canSend 由 @Watch 维护, 不在 build 内求值
  @State @Watch('onSendingChanged') sending: boolean = false
  // FIX-2c: 发送钮可用性 = 输入非空且未发送中(Windows Composer.tsx:95 同为父侧计算)。
  //   原因: 父 build 不随 @State input 重跑(KaihongOS 实测), build 内 this.canSend() 只求值一次 → 子恒暗。
  @State canSend: boolean = false
  @State locale: string = 'zh'
  @State expandedTool: string = ''
  @State model: string = ''
  @State chatProvider: string = ''
  @State providers: ProviderRow[] = []
  @State modelMenuOpen: boolean = false
  @State approvalMode: string = 'ask'
  // v7: 工具栏业务信号(旧 topbar 已隐藏, 由 Index 转发 tbReq 到此)
  @StorageProp('wpReq') @Watch('onWpReq') wpReq: string = ''
  // @ 引用
  @State atOpen: boolean = false
  @State atQuery: string = ''
  @State atHits: string[] = []
  @State atSearching: boolean = false
  @State atErr: string = ''
  /** LOC-F3g:搜索结果里「相对路径 → 绝对路径」(内核 /api/fs/search 每条都给 rel 与 path)。任务体的 attachments 要发绝对路径
   *  (Windows App.tsx L911 发 a.path):内核按自己的进程工作目录解析相对路径, 工作目录与工作区不是同一个目录时全部无效、整条任务 400。 */
  private atPaths: Map<string, string> = new Map<string, string>()
  @State attachments: string[] = []
  // v7 §5.11: 展开的工具卡按"名#序号"定位(同名工具多次出现可分别展开)
  @StorageProp('chatRev') chatRev: number = 0
  @StorageProp('sseConnected') sseConnected: boolean = false
  @StorageProp('localeRev') @Watch('onLocaleRev') localeRev: number = 0
  @StorageProp('settingsOpen') settingsOpen: boolean = false
  // LOC-F2a(Windows App.tsx L91 modelKnown / state.model): 没有可用的对话模型时输入卡提示、发送前拦下(needsModelSetup)
  @StorageProp('modelKnown') modelKnown: boolean = false
  @StorageProp('currentModel') currentModel: string = ''
  private store: AppStore = AppStore.get()
  private storeL: StoreListener | null = null
  private scroller: Scroller = new Scroller()
  // FIX-1(1): 会话流视口实测高 → 空状态竖向间距分档(充足 / 紧凑); 演示模式与有消息的会话流同样不得被输入卡遮挡
  @State streamH: number = 0
  // v7 O3-10 E10: 用户上滚离底 >40 → farFromBottom; 期间来新内容 → unread; 点击胶囊/贴底 → 清
  @State unread: boolean = false
  /** 监督者顺手(E13): 消息列表不在顶部 → 输入卡上沿 0.5px 发丝线(Windows composer.css .composer.is-scrolled inset 0 0.5px 0 separator) */
  @State composerScrolled: boolean = false
  private farFromBottom: boolean = false
  private lastItemCount: number = 0
  private clipH: number = 0
  private contentH: number = 0
  // LOC-F3z(Windows stream-follow.ts): 只有用户自己发的滚动才改「已滚离」—— 程序跟底的滚动帧、新内容刚上屏那一刻都不算
  private userScrolling: boolean = false
  /** LOC-F3z: 窗口宽(Index 在三栏区量到、发布到 AppStorage 的那一份;侧栏是不是抽屉按它判)→ 没有会话时空状态副标题在窄窗下换一句 */
  @StorageProp('winW') winW: number = 1280

  /** O3-12 K: localeRev 变化 → 重读 AppStorage(此前仅 aboutToAppear 读一次, 冷启动读到旧值) */
  private onLocaleRev(): void {
    this.locale = AppStorage.get<string>('locale') ?? this.store.locale
  }

  aboutToAppear(): void {
    this.locale = AppStorage.get<string>('locale') ?? this.store.locale
    this.loadState()
    this.storeL = {
      onChatState: (st: ChatState) => {
        const wasRunning = this.chat.running || this.chat.approval !== null
        this.chat = st
        // v7 O3-10 E10: 贴底时新内容自动跟随(Windows pinToBottom); 离底时置「有新内容」
        const n = Array.isArray(st.items) ? st.items.length : 0
        if (n !== this.lastItemCount) {
          if (lightsNewContent(this.farFromBottom) && n > this.lastItemCount) {
            this.unread = true
          }
          this.lastItemCount = n
        }
        if (!this.farFromBottom) {
          this.pinToBottom()
        }
        // v7 O3-2 B8: 运行态进出都发布(避免每帧 SSE 重写 AppStorage; 进/出忙态才发)
        if (wasRunning || st.running || st.approval !== null) {
          this.publishTb()
        }
      },
      onServerState: (st: StateObj | null) => {
        if (st !== null) {
          this.model = st.model
          // FIX-22: state 帧(含 enterDemo → startSse → adoptServerState 的假宿主 state)同步审批模式。
          //  真机实证: 装机脚本先以真实模式启动(plan=reconnect, 内核 approval=auto), 再 --ps hmhDemo 1 进演示; 旧实现只在
          //  aboutToAppear 的 loadState 读一次 → 演示态沿用了真实内核的 auto, 工具栏冒出「自动批准」徽章(Windows 演示态 ask 无徽章)。
          const ap = st.approval
          if (ap === 'ask' || ap === 'auto') {
            this.approvalMode = ap
          }
          // O3-14: providers 随 state 帧同步 —— aboutToAppear 的 loadState 可能早于 enterDemo(真实内核 providers=19),
          //  之后不再重拉 → 菜单选「demo-vision」在 this.providers 找不到 → 静默 no-op, 切换模型 Toast 永不出现。
          //  Windows App.tsx switchModel 后 refreshProviders(); 本平台 state 帧自带 providers(Windows L414 同源)。
          this.setProvidersFrom(st.providers)
          if (typeof st.chatProvider === 'string' && st.chatProvider !== '') {
            this.chatProvider = st.chatProvider
          }
        }
        this.publishTb()   // FIX-3 B8: busySessions 在 state 帧/REST 里(Windows L414 setBusySessions), 变化即刷胶囊
      },
      onSseStatus: (_c: boolean, _m: string) => {
      }
      }
    if (this.storeL !== null) {
      AppStore.get().setListener(this.storeL)
    }
  }

  aboutToDisappear(): void {
    this.cursorStop()
    if (this.storeL !== null) {
      AppStore.get().removeListener(this.storeL)
    }
  }

  private L(key: string): string {
    return t(key, this.locale === 'en' ? 'en' : 'zh')
  }

  /** /api/state 的 providers(object[] | undefined) → ProviderRow[]; 非数组时不动。 */
  private setProvidersFrom(pv: Object | undefined): void {
    if (!(pv instanceof Array)) {
      return
    }
    const arr = pv as Object[]
    const rows: ProviderRow[] = []
    for (let i = 0; i < arr.length; i++) {
      const p = arr[i] as Record<string, Object>
      const n = p['name']
      if (typeof n === 'string' && n !== '') {
        const mo = p['model']
        rows.push({ name: n as string, model: typeof mo === 'string' ? mo as string : '', purposes: [] } as ProviderRow)
      }
    }
    this.providers = rows
  }

  private async loadState(): Promise<void> {
    try {
      const st = await this.store.api().getJson<Object>('/api/state')
      const o = st as Record<string, Object>
      const m = o['model']
      if (typeof m === 'string') {
        this.model = m as string
      }
      const cp = o['chatProvider']
      if (typeof cp === 'string') {
        this.chatProvider = cp as string
      }
      const ap = approvalOf(o)   // FIX-3 B10: settings.approval(真机 /api/state 嵌套), 旧读顶层永远 undefined
      this.approvalMode = ap
      this.setProvidersFrom(o['providers'])
      this.publishTb()   // v7 O3-2: /api/state 到位 → 工具栏 B10 审批徽章
    } catch (e) {
    }
  }

  /** v7 O3-2: 向统一工具栏发布审批模式 / 运行态(Windows App.tsx approvalMode + runStatus)
   *  FIX-3 B8: Windows 的 runStatus 是全局流上的应用级状态(run.started 不分会话 L188; completed/failed L250/L263),
   *  只有 waiting_approval 门控 inView(L233)。旧实现只看当前会话 reducer 的 running, 依赖一次性 busy:true 帧 →
   *  中途打开运行中会话 / 无会话时胶囊永不出现。现并入 /api/state 的 busySessions(Windows L414/L945 同源)。 */
  private publishTb(): void {
    AppStorage.setOrCreate('approvalMode', this.approvalMode)
    // FIX-23: 等待审批 → 运行中 → 上一次运行结果(completed / failed 保持到切换会话 / 新建 / 中断; Windows App.tsx L251/L264/L520/L554/L861)
    const rs = runStatusOf(this.chat.approval !== null, this.chat.running, this.busyCount(), this.store.lastRunResult)
    AppStorage.setOrCreate('runStatus', rs)
  }

  /** FIX-3 B8: 运行中的会话数(/api/state busySessions; 守卫 @Prop 读 undefined 坑) */
  private busyCount(): number {
    const st = this.store.serverState
    if (st === null || st === undefined) {
      return 0
    }
    const bs = st.busySessions
    return bs instanceof Array ? bs.length : 0
  }

  /** v7: 执行工具栏转发的业务请求 */
  private onWpReq(): void {
    const k = this.wpReq
    if (k === '' || k === undefined) {
      return
    }
    if (k === 'approval') {
      void this.switchApproval(nextApproval(this.approvalMode))
    } else if (k === 'locale') {
      const nl = this.locale === 'zh' ? 'en' : 'zh'
      this.locale = nl
      this.store.saveLocale(nl)
    } else if (k === 'stop') {
      this.doInterrupt()
    } else if (k.startsWith('model:')) {
      const name = k.slice(6)
      for (const p of this.providers) {
        if (p.name === name) {
          this.doModel(p.name)
          return
        }
      }
    }
  }

  build() {
    Column({ space: 0 }) {
      // v7: 旧 topbar 由统一工具栏(蓝本 §5.8)取代, 折叠为 0 高; 业务经 wpReq 信号驱动
      Column() {
        this.topbar(this.themeRev)
      }
      .height(0)
      .width('100%')
      .visibility(Visibility.Hidden)
      .hitTestBehavior(HitTestMode.None)
      this.stream(this.themeRev)
      Composer({
        input: this.input,          // FIX-2c: @Link 双向绑定(父 @State input ↔ 子), 入参写法同 Sidebar.activeId
        canSend: this.canSend,     // FIX-2c: @Watch 维护的 @State, build 内只读不求值
        busy: this.chat.running,
        sending: this.sending,
        attachments: this.attachments,
        atOpen: this.atOpen,
        atQuery: this.atQuery,
        atHits: this.atHits,
        atSearching: this.atSearching,
        atErr: this.atErr,
        demo: this.store.isDemo(),
        noSession: this.activeId === '' || typeof this.activeId !== 'string',
        locale: this.locale,
        onInput: (v: string) => {
          this.input = v            // FIX-2c: @Watch('onInputChanged') 同步 canSend
        },
        noModel: needsModelSetup(this.modelKnown, this.currentModel),
        onSetupModel: () => this.openModelSetup(),
        onSend: () => this.doSend(),
        onStop: () => this.doInterrupt(),
        onToggleAt: () => {
          this.atOpen = !this.atOpen
        },
        onAtQuery: (v: string) => {
          // O3-6 F6: 输入即搜(Windows App.tsx L1154 queryChange → searchFiles; 空 q 清结果)
          this.atQuery = v
          void this.doAtSearch()
        },
        onAtSearch: () => this.doAtSearch(),
        onAtClose: () => {
          this.atOpen = false
          this.atHits = []
        },
        onAtPick: (rel: string) => {
          // LOC-F3g(Windows App.tsx L1254-1259):点选 = 加附件(列表里已有的不重复)+ 关选择器 + 清空搜索词;焦点回输入框在 Composer 里做
          this.attachments = addAttachment(this.attachments, rel)
          this.atOpen = false
          this.atHits = []
          this.atQuery = ''
        },
        onChipRemove: (rel: string) => this.removeAttachment(rel),
        onUpload: () => this.notWired('upload'),
        onFolder: () => this.notWired('folder')
      })   // FIX-2c: 去掉 `as ComposerOpts` 断言 — @Link 与对象字面量 as 断言共存时编译报 input missing
      .width('100%')
      .flexShrink(0)   // 输入区不参与 Scroll 的剩余空间分配(与 Composer 根 flexShrink(0) 双保险)
      .border({
        width: this.composerScrolled ? { top: 0.5 } : { top: 0 },
        color: this.tc(Th.c.separator)
      })
      .id('p-composer')   // O3-13 parity: 输入区区域根
    }
    .height('100%')
    .width('100%')
    .backgroundColor(this.tc(Th.c.bgWindow))
    .opacity(this.themeRev >= 0 ? 1 : 1)   // 主题依赖
  }

  // ---------- topbar ----------
  @Builder
  topbar(themeRev: number) {   // O2-e: 值参建立主题依赖(无参 @Builder 读 Th.c 不重绘)
    Row({ space: 8 }) {
      Circle({ width: 8, height: 8 })
        .fill(this.sseConnected ? this.tc(Th.c.completed) : this.tc(Th.c.failed))
      Text(this.sseConnected ? `${this.L('status.connected')} · ${this.store.serverState?.daemonVersion ?? ''}` : this.L('status.failed'))
        .fontSize(12)
        .fontColor(this.tc(Th.c.text3))
      if (this.store.serverState?.workspace !== null && this.store.serverState?.workspace !== undefined) {
        Text(this.store.serverState.workspace.name)
          .fontSize(12)
          .fontColor(this.tc(Th.c.text3))
          .border({ width: 1, color: this.tc(Th.c.border2) })
          .borderRadius(999)
          .padding({ left: 10, right: 10, top: 2, bottom: 2 })
      }
      Blank()
      // 模型 pill(点击直接切模型——用户要求不用进设置)
      Column({ space: 0 }) {
        Text(`${this.model !== '' ? this.model : this.L('top.model')} ▾`)
          .fontSize(13)
          .fontWeight(FontWeight.Medium)
          .fontColor(this.tc(Th.c.brand))
          .border({ width: 1.5, color: this.tc(Th.c.brand) })
          .borderRadius(999)
          .padding({ left: 12, right: 12, top: 4, bottom: 4 })
          .onClick(() => {
            this.modelMenuOpen = !this.modelMenuOpen
          })
        if (this.modelMenuOpen) {
          Column({ space: 2 }) {
            Scroll() {
              Column({ space: 2 }) {
                ForEach(this.providers, (p: ProviderRow) => {
                  Row({ space: 6 }) {
                    Text(isCurrentProvider(p.name, p.model, this.model, this.chatProvider) ? '✓' : ' ')
                      .fontSize(11)
                      .fontColor(this.tc(Th.c.completed))
                    Text(modelChipLabel(p.name, p.model))
                      .fontSize(12)
                      .fontColor(this.tc(Th.c.text))
                      .layoutWeight(1)
                      .maxLines(1)
                  }
                  .width('100%')
                  .padding({ left: 10, right: 10, top: 7, bottom: 7 })
                  .borderRadius(6)
                  .onClick(() => this.doModel(p.name))
                }, (p: ProviderRow) => p.name)
              }
              .width('100%')
            }
            .constraintSize({ maxHeight: 260 })
          }
          .width(260)
          .padding(4)
          .backgroundColor(this.tc(Th.c.l2))
          .border({ width: 1, color: this.tc(Th.c.border2) })
          .borderRadius(10)
        }
      }
      .width(140)

      Text(this.L('set.approvalMode') + ':' + this.approvalMode + ' ▾')
        .fontSize(12)
        .fontWeight(FontWeight.Medium)
        .fontColor(this.approvalMode === 'auto' ? this.tc(Th.c.completed) : this.tc(Th.c.waiting))
        .padding({ left: 8, right: 8, top: 3, bottom: 3 })
        .linearGradient(Th.solid(this.approvalMode === 'auto' ? this.tc(Th.c.brandBg) : this.tc(Th.c.l1)))
        .borderRadius(999)
        .border({ width: 1, color: this.approvalMode === 'auto' ? this.tc(Th.c.brand) : this.tc(Th.c.border2) })
        .onClick(() => {
          void this.switchApproval(nextApproval(this.approvalMode))
        })
      // ⚙ 高对比度设置按钮(用户反馈:原 text3 色太模糊)
      Text(this.locale === 'en' ? 'Settings' : '设置')
        .fontSize(12)
        .fontWeight(FontWeight.Medium)
        .fontColor(this.tc(Th.c.brand))
        .padding({ left: 10, right: 10, top: 4, bottom: 4 })
        .linearGradient(Th.solid(this.tc(Th.c.brandBg)))
        .borderRadius(6)
        .border({ width: 1, color: this.tc(Th.c.brand) })
        .onClick(() => {
          AppStorage.setOrCreate('settingsOpen', true)
        })
      Text(this.locale === 'zh' ? '中' : 'EN')
        .fontSize(12)
        .fontColor(this.tc(Th.c.text3))
        .border({ width: 1, color: this.tc(Th.c.border2) })
        .borderRadius(999)
        .padding({ left: 8, right: 8, top: 2, bottom: 2 })
        .onClick(() => {
          const nl = this.locale === 'zh' ? 'en' : 'zh'
          this.locale = nl
          this.store.saveLocale(nl)
        })
      if (this.chat.running) {
        Button(this.locale === 'en' ? 'Stop' : '停止')
          .fontSize(12)
          .height(28)
          .linearGradient(Th.solid(this.tc(Th.c.danger)))
          .onClick(() => this.doInterrupt())
      }
    }
    .padding({ left: 16, right: 16, top: 8, bottom: 8 })
    .width('100%')
    .backgroundColor(this.tc(Th.c.l2))
  }

  // ---------- stream ----------
  @Builder
  stream(themeRev: number) {   // O2-e: 值参建立主题依赖(无参 @Builder 读 Th.c 不重绘)
    // v7 O3-10: Scroll + 「有新内容」胶囊同栈(Windows .stream 是 position:relative, .stream-unread absolute 底 12 居中); 禁 .overlay()
    Stack({ alignContent: Alignment.Bottom }) {
      Scroll(this.scroller) {
        Column({ space: 12 }) {
          if (this.streamEmpty()) {
            // 空状态(Windows stream.css .stream-empty 一段 + ChatStream.tsx L191-193;2026-12-12 按 Windows 的真实渲染逐项重对 ——
            // 原先照蓝本做的 72px 图标底块、上 72 / 下 24 的内边距、加高到 36 的按钮都不在基准里):
            //   四周内边距 24、子项间距 6;裸 44px 图标(下边距 6)+ 标题 22/26 semibold + 正文 13/19.5(下边距 12)+ 按钮 28 高。
            //   两种形态: 没有当前会话 = 「开始新会话」+ 新建会话按钮; 已在会话里 = 「描述你的目标」, 没有按钮。
            Column({ space: 6 }) {
              LucideIcon({ name: 'square-pen', side: 44, color: this.tc(Th.c.label3) })   // LOC-F3h:Windows ChatStream.tsx L190 size 44、描边 1.75(原先是 1.5, 比 Windows 细)
                .margin({ bottom: 6 })
              Text(this.L(this.noSession() ? 'stream.emptyTitle' : 'stream.emptyTitleWithSession'))
                .fontSize(Metrics.fontTitle1)
                .lineHeight(Metrics.title1LH)
                .fontWeight(600)   // Windows semibold;SDK 的 FontWeight 没有 SemiBold(数字 600)
                .fontColor(this.tc(Th.c.label))
              Text(this.L(this.emptyBodyKey()))
                .fontSize(Metrics.fontBody)
                .lineHeight(19.5)   // Windows .stream-empty-text line-height 1.5
                .fontColor(this.tc(Th.c.label2))
                .textAlign(TextAlign.Center)
                .constraintSize({ maxWidth: 360 })
                .margin({ bottom: 12 })
              if (this.noSession()) {
                Button(this.L('stream.newChat'))   // Windows .btn.primary: min-h 28 · pad 0 12 · r8 · medium
                  .fontSize(Metrics.fontBody)
                  .fontWeight(FontWeight.Medium)
                  .fontColor(this.tc(Th.c.onAccent))
                  .linearGradient(Th.solid(this.tc(Th.c.accent)))
                  .borderRadius(Metrics.btnRadius)
                  .height(Metrics.btnH)
                  .padding({ left: 12, right: 12 })
                  .onClick(() => this.emitNewSession())
              }
            }
            .width('100%')
            .padding(24)
            .justifyContent(FlexAlign.Center)
            .alignItems(HorizontalAlign.Center)
          }
          // v7 O3-10: 单一交错 items 列表(回放 40 + 实时), E1/E2/E4/E5/E6/E8 全在 StreamItemsView
          if (!this.streamEmpty()) {   // 空状态时不挂空的列表: Windows 空状态时没有这个兄弟节点(挂着一个 1px 的空列会把居中的空状态顶高 6.5px)
            StreamItemsView({
              items: this.chat.items,
              sessionId: this.activeId,
              locale: this.locale,
              streaming: this.chat.streaming,
              streamBuf: this.chat.streamBuf,
              sending: this.sending,
              wait: this.chat.wait,
              queuedId: this.chat.queuedId,
              onSetupModel: () => { this.openModelSetup() },
              onDecide: (id: string, granted: boolean) => this.doApprove(id, granted)
            })
          }
        }
        .padding({ left: 24, right: 24, top: 20, bottom: 16 })   // O3-17: = Windows .stream padding 20 var(--hmh-space-xl=24) 16(原 16/16/8 差 8)
        .constraintSize({ maxWidth: 820 })
        .width('100%')
        .onAreaChange((_o: Area, n: Area) => {
          const h = n.height
          const v = typeof h === 'number' ? h : parseInt(h.toString(), 10)
          if (!Number.isNaN(v) && v > 0 && v !== this.contentH) {
            // LOC-F3z: 内容变高不在这里量「离底」(新内容刚上屏、还没跟到底, 这一刻量出来像用户上滚了)
            this.contentH = v
          }
        })
      }
      .width('100%')
      .height('100%')   // FIX-22 B3: Stack 内 layoutWeight 无效, 不设高则 Scroll = 内容高被 Stack(Bottom) 推到底(短会话贴底); Windows .stream flex:1 撑满
      .constraintSize({ minHeight: 0 })
      // LOC-F3d:空状态居中靠 Scroll 的内容对齐 —— 内容比视口短时居中、比视口长时照常从头滚动
      //   (Windows stream.css L8-9 .stream-col{flex:1 0 auto} + .is-empty{justify-content:center})。
      //   不用「内容列设最小高度」: 这个平台上 constraintSize 的约束只在节点创建时算一次, 状态之后变了不重新应用
      //   (2026-12-12 探针实测: 视口高 538 → 658, 列高不变);百分比最小高度在 Scroll 里也不生效(原先的 FIX-1 因此一直靠顶)。
      .align(this.streamEmpty() ? Alignment.Center : Alignment.Top)
      .scrollable(ScrollDirection.Vertical)
      .scrollBar(BarState.Auto)
      .onAreaChange((_o: Area, n: Area) => {
        // FIX-1(1): 视口高变化 → 重算空状态分档
        const h = n.height
        const v = typeof h === 'number' ? h : parseInt(h.toString(), 10)
        if (!Number.isNaN(v) && v > 0 && v !== this.streamH) {
          this.onViewport(v)   // LOC-F3z
        }
      })
      .edgeEffect(EdgeEffect.None)   // FIX-22 B3: Windows .stream 无 overscroll; Spring 让不足一屏的内容被拉底
      .id('p-stream')   // O3-13 parity: 会话流区域根
      // LOC-F3z: 这一帧滚动是谁发的 —— 先于 onDidScroll 到;程序自己的(scrollTo / scrollEdge)不算用户滚动
      .onWillScroll((_x: number, _y: number, _st: ScrollState, src: ScrollSource) => {
        this.noteScrollSource(src)
      })
      .onDidScroll((_x: number, _y: number, _st: ScrollState) => {
        // E10: 用户上滚离底 > 40vp(Windows BOTTOM_SLACK) → 置 farFromBottom, 新内容到达时显示「有新内容」
        this.updateFar()
      })
      // E10 胶囊: 离底 + 有未读 → 显示; 点击回底
      StreamUnread({
        visible: this.unread,
        locale: this.locale,
        onTap: () => this.pinToBottom()
      })
      .margin({ bottom: 12 })
    }
    .layoutWeight(1)
    .width('100%')
  }

  // ---------- composer: v7 浮动输入卡(蓝本 §5.12), 独立组件 → 修复塌缩 ----------
  //   FIX-2(1): 原为无参 @Builder composer(); 实测(探针 hilog)它在 @State input 变化时不重执行 → 子 @Prop 不更新
  //   且偶发 update 周期读成 undefined(崩溃根因)。改为 build() 内联: Composer 直接进 WorkspacePane render 树, @State 依赖生效。
  //   状态/业务仍在本组件; Composer 只渲染 + 回调。Enter 发送 / Shift+Enter 换行链路在 Composer 内原样保留。

  private removeAttachment(rel: string): void {
    const kept: string[] = []
    for (let i = 0; i < this.attachments.length; i++) {
      if (this.attachments[i] !== rel) {
        kept.push(this.attachments[i])
      }
    }
    this.attachments = kept
  }

  /** FIX-7: 空态「新建会话」钮 → Index.newSessionLayer()(经 newSessionRev 信号; 此前 openSessionReq 无人消费 = 空操作) */
  private emitNewSession(): void {
    AppStorage.setOrCreate('newSessionRev', (AppStorage.get<number>('newSessionRev') ?? 0) + 1)
  }

  /** 发提示条: 走 components/Toast, 种类与 Windows toast({ text, kind }) 相同(LOC-F3s 前走旧信号, 一律按 info 渲染) */
  private showToast(text: string, kind: string = 'info'): void {
    toast(text, kind)
  }

  /** "+" 菜单 — 平台差异 D-14:
   *  本机模式(内核在同一台设备, LOC-3): 与 Windows 1:1 ——
   *    上传文件 = Windows uploadFiles L800-812: pickFiles → 绝对路径进 attachments(内核 server.ts L1003-1022 对 attachments 做 resolve+insideWs+stat,
   *      工作区外的文件发送时被内核剔除, 与 Windows 同); 选择文件夹 = Windows pickFolderAsWorkspace L815-828: 选目录 → 添加为工作区(不切换)→ Toast「已添加工作区 <名>」。
   *  远程模式(内核跑在 Windows 宿主, O3-11 实证): 设备沙箱文件 / 设备本地目录对内核不可达 → 保留说明 Toast, 不静默失败。 */
  private notWired(kind: string): void {
    const en = this.locale === 'en'
    if (isLocalKernelUrl(this.store.baseUrl) !== '') {
      if (kind === 'upload') {
        void this.pickFilesLocal()
      } else {
        void this.pickFolderLocal()
      }
      return
    }
    if (kind === 'upload') {
      this.showToast(en ? 'Remote mode: the kernel only reads files already inside the workspace on the computer. Upload is available on the desktop version.'
        : '远程模式:内核只能读取电脑上工作区内的文件,上传文件请在电脑版操作')
    } else {
      this.showToast(en ? 'Remote mode: folders must be added on the computer running the kernel (desktop version).'
        : '远程模式:工作区文件夹需在运行内核的电脑上添加(电脑版)')
    }
  }

  /** LOC-3 D-14: Windows uploadFiles —— 多选文件 → 真实路径进附件(去重, 最多 10; 取消静默) */
  private async pickFilesLocal(): Promise<void> {
    const paths = await pickFilePaths()
    if (paths.length === 0) {
      return
    }
    this.attachments = uploadPathsOf(this.attachments, paths)
  }

  /** LOC-3 D-14: Windows pickFolderAsWorkspace —— 选目录 → 添加为工作区(不切换) → Toast composer.folderAdded; 失败 Toast wsAddFailed */
  private async pickFolderLocal(): Promise<void> {
    const p = await pickDirectoryPath()
    if (p === '') {
      return
    }
    const r = await addWorkspaceByPath(this.store, p)
    if (r.ok) {
      AppStorage.setOrCreate('wsReloadRev', (AppStorage.get<number>('wsReloadRev') ?? 0) + 1)
      this.showToast(this.L('comp.folderAdded').replace('{n}', wsNameOf(p)), 'success')
    } else {
      this.showToast(this.L('dock.addWsFailedPrefix') + r.error, 'error')
    }
  }

  /** 流式光标呼吸: onAppear 起定时器每 1s 翻转 breath(1 ↔ .25), onDisappear 清除 */
  private cursorTimer: number = -1
  @State breath: boolean = true

  private cursorTick(): void {
    this.cursorTimer = setTimeout(() => {
      this.breath = !this.breath
      this.cursorTick()
    }, Th.reduceMotion ? 600 : 1000)
  }

  private cursorStop(): void {
    if (this.cursorTimer >= 0) {
      clearTimeout(this.cursorTimer)
      this.cursorTimer = -1
    }
  }

  // ---------- 动作 ----------
  /** O3-10 F: 审批模式切换 = 权威在 runtime(Windows App.tsx L397-401 switchApproval → bridge.approvalSet 再 set 本地)。
   *  旧实现只翻本地 approvalMode 不 POST 内核: 内核 settings.approval 仍为 auto → 任务自动批准, 审批卡永不出现(E5 真机漏拍根因)。
   *  POST /api/config {approval} 与 SettingsPage.doApproval 同款; 成功才翻本地 + 发布工具栏。 */
  private async switchApproval(m: string): Promise<void> {
    try {
      const body: ApprovalReq = { approval: m }
      const resp = await this.store.api().postJson<Object>('/api/config', body)
      const o = resp as Record<string, Object>
      if (approvalAckOk(o)) {
        this.approvalMode = m
        this.publishTb()
      }
    } catch (e) {
      // 内核不可达: 保持原值(不假切换)
    }
  }

  private async doModel(name: string): Promise<void> {
    try {
      const reqBody: ModelReq = { name: name }
      const resp = await this.store.api().postJson<Object>('/api/model', reqBody)
      const o = resp as Record<string, Object>
      if (o['ok'] === true) {
        const m = o['model']
        const shown = typeof m === 'string' && m !== '' ? m as string : name   // Windows L424: r.model ?? name
        if (typeof m === 'string') {
          this.model = m as string
        }
        this.chatProvider = name
        // O3-14: 切换模型成功 Toast(Windows App.tsx L424 success 2500ms; 此前深开鸿静默 → p-toast 空证据无法出)
        toast(t('tb.modelSwitched', this.locale as Locale).replace('{m}', shown), 'success', 2500)
      }
      this.modelMenuOpen = false
    } catch (e) {
      this.modelMenuOpen = false
    }
  }

  private async doAtSearch(): Promise<void> {
    const q = this.atQuery.trim()
    if (q === '') {
      // O3-6 F6: 空 query = 清空结果(Windows searchFiles L745 setAttResults([])), 不报错
      this.atHits = []
      this.atErr = ''
      return
    }
    this.atSearching = true
    this.atErr = ''
    this.atHits = []
    try {
      const resp = await this.store.api().getJson<Object>(`/api/fs/search?q=${encodeURIComponent(q)}`)
      const o = resp as Record<string, Object>
      const res = o['results']
      if (res instanceof Array) {
        const hits: string[] = []
        const arr = res as Object[]
        for (let i = 0; i < arr.length; i++) {
          const h = arr[i] as Record<string, Object>
          const rel = h['rel']
          if (typeof rel === 'string' && rel !== '') {
            hits.push(rel as string)
            const ap = h['path']
            if (typeof ap === 'string' && ap !== '') {
              this.atPaths.set(rel as string, ap)
            }
          }
        }
        // O3-6 F6: 结果 ≤12(Windows App.tsx L747 slice(0, 12)); 空态由 Composer 按 query 渲染
        this.atHits = hits.slice(0, 12)
      }
    } catch (e) {
      this.atErr = this.errText(e)
    }
    this.atSearching = false
  }

  /** FIX-2(1): 发送钮可用性 = 输入非空且未发送中; 由父侧计算后以 @Prop 传给 Composer
   *    (KaihongOS 上 Composer.build 内直接读 @Prop input 求值得不到真实值, 发送钮恒暗; Windows Composer.tsx:95 同为父侧计算) */
  private recomputeCanSend(): void {
    const ok = typeof this.input === 'string' && this.input.trim() !== '' && !this.sending
    if (ok !== this.canSend) {
      this.canSend = ok
    }
  }

  private onInputChanged(): void {
    this.recomputeCanSend()
  }

  private onSendingChanged(): void {
    this.recomputeCanSend()
  }

  /** LOC-F2a(Windows App.tsx L840 / L1152-1153): 输入卡「去配置」→ 设置 › 模型服务。
   *  设置层由 Index 管(同 tbReq 的 'approval' 那条): 这里先选页签, 再发信号让 Index 代开(wpOpenSettingsRev 只挂计数, 信号在回调里读)。 */
  private openModelSetup(): void {
    AppStorage.setOrCreate('settingsTab', 'providers')
    AppStorage.setOrCreate('wpOpenSettingsRev', (AppStorage.get<number>('wpOpenSettingsRev') ?? 0) + 1)
  }

  private async doSend(): Promise<void> {
    // LOC-F2a(Windows App.tsx L840): 已从内核读到过状态且没有可用的对话模型 → 不发请求、不进运行态、草稿保留、不出现用户气泡
    if (needsModelSetup(this.modelKnown, this.currentModel)) { return }
    const text = this.input
    if (text === '') {
      return
    }
    this.sending = true
    // FIX-19: demo mode always sends mode 'ask' (Windows send() hardcodes 'ask', App.tsx L843, so the demo chain
    // always reaches the approval card). Real-kernel path untouched (mode decides whether the kernel waits).
    const demo = this.store.isDemo()
    // POL1d(Windows POL1d, App.tsx send):空状态下直接发送 = 先新建会话(与「新建会话」钮同一条路 —— store.openLocalSession:本地占位 id、
    //   开它的流、Index 收到信号后设为当前会话),再把文字发进这个新会话。此前没有会话时输入框是禁用的(要先 Ctrl+N)。
    const sid = this.activeId !== '' ? this.activeId : this.store.openLocalSession()
    const body: TaskReq = { text: text, mode: demo || this.approvalMode !== 'auto' ? 'ask' : 'auto', sessionId: sid }
    // LOC-F3g(Windows App.tsx L911):任务体的 attachments 发绝对路径(搜索结果里记下的 path; 没记下的原样发)
    if (this.attachments.length > 0) {
      body.attachments = this.attachments.map((rel: string): string => this.atPaths.get(rel) ?? rel)
    }
    // Windows App.tsx L924:自己的气泡文字 = 「@相对路径 ⏎ 正文」(正文前面列出附件; 去重键与等待态仍用正文)
    const attLine = this.attachments.map((rel: string): string => '@' + rel).join(' ')
    const shownText = this.attachments.length > 0 ? attLine + '\n' + text : text
    // FIX-19: order aligned with Windows App.tsx L836-842: clear input -> running -> dedupe key -> local user row -> POST.
    // (old order waited for the response before markSent + pushLocalUser; run.started saw an empty key -> double bubble)
    this.input = ''
    this.attachments = []
    this.atOpen = false
    const uid = this.store.sendOptimistic(text, shownText)
    try {
      const resp = await this.store.api().postJson<Object>('/api/task', body)
      const o = resp as Record<string, Object>
      if (o['ok'] !== true) {
        // LOC-F3b(Windows send L927-930): 答复不是 ok → 撤下占位, 出一张「发送失败, 请重试」的卡;
        // 原文 = 发送失败(host 未就绪或拒绝), 后面可跟「 [code]」(code 就是 SEND_FAILED 时 / 没有时不跟)
        const c = o['code']
        const cs = typeof c === 'string' ? c as string : ''
        const reason = cs !== '' && cs !== 'SEND_FAILED' ? ` [${cs}]` : ''
        this.store.pushSendError(this.L('err.sendFailed') + reason, sid, this.L('err.noRun'))
      } else if (isQueuedReply(o)) {
        // 会话还在运行: 内核把这条任务排了队, 轮到它开始(run.started)之前气泡下方显示「排队中」
        this.store.markQueued(uid)
      }
    } catch (e) {
      this.store.pushSendError(this.errText(e), sid, this.L('err.noRun'))
    }
    this.sending = false
  }



  private async doInterrupt(): Promise<void> {
    this.store.clearRunResult()   // FIX-23: Windows interrupt L861 setRunStatus('')
    this.store.requestStop(this.activeId)   // LOC-F3b: 等待占位 / 排队标记立刻撤下, 记下停止的时刻
    this.publishTb()
    try {
      const req: SimpleSidReq = { sessionId: this.activeId }
      await this.store.api().postJson<Object>('/api/interrupt', req)
    } catch (e) {
    }
  }

  /** v7 O3-10 E5: 先本地置 decided(Windows ChatStream decide, 点按钮即置), 再发请求 */
  private async doApprove(id: string, granted: boolean): Promise<void> {
    this.store.decideApproval(id, granted)
    this.chat.approval = null
    this.publishTb()
    try {
      const req: ApproveReq = { granted: granted, sessionId: this.activeId }
      await this.store.api().postJson<Object>('/api/approve', req)
    } catch (e) {
    }
  }

  /** LOC-F3z(Windows stream-follow.ts): 记这一帧滚动是谁发的 —— 只有用户发的(拖动 / 惯性 / 过滚 / 滚轮与键盘 / 拖滚动条)才允许改「已滚离」;
   *  程序自己的(scrollTo / scrollEdge, 含跟底的动画)不算, 否则新内容刚上屏、还没跟到底的那一刻会被判成用户上滚了 */
  private noteScrollSource(src: ScrollSource): void {
    this.userScrolling = src !== ScrollSource.SCROLLER && src !== ScrollSource.SCROLLER_ANIMATION
  }

  /** 当前滚动位置(px);读不到当 0 */
  private scrollY(): number {
    try {
      const off = this.scroller.currentOffset()
      return typeof off.yOffset === 'number' ? off.yOffset : 0
    } catch (e) {
      return 0
    }
  }

  /** 滚动之后(onDidScroll): 发丝线跟着滚动位置走(程序滚动也算);「已滚离」只在用户发的滚动之后才改 */
  private updateFar(): void {
    const y = this.scrollY()
    // E13 发丝线: 列表不在顶部(y > 0.5)即显示; 回到顶部去掉(与 Windows .is-scrolled 同判)
    if ((y > 0.5) !== this.composerScrolled) {
      this.composerScrolled = y > 0.5
    }
    if (this.userScrolling) {
      this.measureBottom()
    }
  }

  /** 量「离底」(Windows measure): 内容与视口都量到了才算;离底 >= 40vp(Windows BOTTOM_SLACK)算已滚离, 回到贴底清「有新内容」 */
  private measureBottom(): void {
    const measured = this.contentH > 0 && this.clipH > 0
    this.farFromBottom = isFarFromBottom(gapToBottom(this.contentH, this.clipH, this.scrollY()), measured)
    if (!this.farFromBottom) {
      this.unread = false
    }
  }

  /** 视口高变化(窗口缩放 / 检查器收展 / 输入区长高;Windows ResizeObserver): 原来贴底、且此刻离底已超过阈值才跟着到底, 否则只重新量 */
  private onViewport(h: number): void {
    this.streamH = h
    this.clipH = h
    if (resizeFollows(this.farFromBottom, gapToBottom(this.contentH, this.clipH, this.scrollY()))) {
      this.pinToBottom()
    } else {
      this.measureBottom()
    }
  }

  /** 空状态副标题的词条(Windows narrow-copy.ts emptyBodyNoSession): 有会话 → 输入提示;没有会话时窗口宽 <= 820 侧栏是抽屉(看不见会话列表),
   *  不说「从左侧选择」(与 pages/Index.ets 的断点同一个窗口宽) */
  private emptyBodyKey(): string {
    if (!this.noSession()) {
      return 'stream.emptyBodyWithSession'
    }
    return this.winW <= 820 ? 'stream.emptyBodyNoSessionNarrow' : 'stream.emptyBody'
  }

  /** 回到底部并清未读。
   *  FIX-22 B3(Windows ChatStream.tsx L120-126 pinToBottom = scrollTop = scrollHeight): 内容不足一屏时浏览器把 scrollTop 钳到 0 → 从顶部开始;
   *  ArkUI scrollEdge(Bottom) 在内容不足一屏时会把内容拉到底(Spring 边缘), 短会话因此贴底。这里只在内容超过一屏时才跟底, 否则回顶。*/
  private pinToBottom(): void {
    this.farFromBottom = false
    this.unread = false
    try {
      if (this.contentH > 0 && this.clipH > 0 && this.contentH > this.clipH + 1) {
        this.scroller.scrollEdge(Edge.Bottom)
      } else {
        this.scroller.scrollEdge(Edge.Top)
      }
    } catch (e) {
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
