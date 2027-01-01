/**
 * v7 浮动输入卡(Windows W3 Composer.tsx + composer.css 1:1, O3-11 对齐):
 *   .composer pad 12 16 6 gap 8 > .composer-card pad 8 gap 8 r18 bg-elevated shadow-sm(无描边; focus-within = 0 0 0 3px accent-fill + shadow-lg)。
 *   底行(.composer-row align-end gap 8): 圆形 "+"(菜单: 引用工作区文件 / 上传文件 / 选择文件夹) | textarea 自增高 44→200 |
 *   圆形发送(arrow-up, 28×28 margin-bottom 8; 运行中 = 注入, **无停止钮**, 停止在工具栏)。
 *   卡下缘 footnote 居中 label-secondary: busy ? hintBusy : enterSends ? hintEnterSend : hintCtrlEnter; 附件 chip h22 圆角 full(file 图标 + 名 + ×)。
 *
 * LOC-3J: 「+」菜单不再画在本组件内部, 改由 Index 根层渲染(components/ComposerMenu.ets, 照 FIX-12(②) 先例):
 *   开合 = AppStorage 'composerMenuOpen'; 点「+」时用 TipAnchor.byId('tip-composer-add') 取钮位置写 AppStorage
 *   (composerMenuX / composerMenuY) 再置开; 选中经 composerMenuPick(信号)+ composerMenuRev(计数)回到这里 → 原 onToggleAt / onUpload / onFolder。
 *   只 @Watch 计数(LOC-3Jb): 信号 + 计数都挂 @Watch 时同一次选中会触发两次。
 *
 * 为何是独立 @Component: O1 起 topbar 折成 height(0) 后, @Builder composer() 在 Scroll(layoutWeight 1) 之后被压到 22px
 *   (dump: Column 638 → Scroll 616 → composer 22, 内容 Row 10px), 父级 flexShrink/constraintSize/minHeight 均无效;
 *   自定义组件有独立测量边界, 父侧 flexShrink(0) 才可靠(本棒实修, dump 见 RESUME)。
 *
 * 状态与业务全部留在 WorkspacePane(本组件只渲染 + 回调), Enter 发送 / Shift+Enter 换行链路原样保留:
 *   TextArea.enterKeyType(EnterKeyType.Send) + onSubmit(doSend)。
 */
import { LengthMetrics } from '@kit.ArkUI'
import { FontStack, Th, Metrics, mix } from '../theme/Theme'
import { LucideIcon } from './LucideIcon'
import { TipAnchor, tipHide, tipHover } from './Tooltip'
import { t } from '../model/I18n'
import { enterAction } from '../model/SettingsBiz'
import { KEY } from '../model/Cmdk'
import { chordInsertHotkey } from '../model/FocusHandoff'

export interface ComposerOpts {
  input: string
  /** FIX-2(1): 发送钮是否可用, 由父侧按 @State input 算好传入(见 canSend 注) */
  canSend: boolean
  busy: boolean
  sending: boolean
  attachments: string[]
  atOpen: boolean
  atQuery: string
  atHits: string[]
  atSearching: boolean
  atErr: string
  /** 内核地址为空 = 演示模式(不发请求; placeholder 提示) */
  demo: boolean
  /** O3-11 → POL1d: 无活动会话(Windows activeSession==='')只用来禁用「+」附件钮; 输入框照常可用, 发送即新建会话 */
  noSession: boolean
  locale: string
  onInput: (v: string) => void
  onSend: () => void
  onStop: () => void
  onToggleAt: () => void
  onAtQuery: (v: string) => void
  onAtSearch: () => void
  onAtClose: () => void
  onAtPick: (rel: string) => void
  onChipRemove: (rel: string) => void
  onUpload: () => void
  onFolder: () => void
}

/** 「+」菜单尺寸(O3-17: 高 3 × 22 + 10 = 76; 菜单左 = 钮左, 菜单底 = 钮顶 - 6)。
 *  开合 / 位置 / 选中信号的键名见下方 @StorageLink / @StorageProp 声明(composerMenuOpen / X / Y / Pick / Rev)。 */
const MENU_H: number = 76
const MENU_GAP: number = 6

@Component
export struct Composer {
  /** FIX-7: Shift+Enter 换行(Windows Composer.tsx: Enter && !shiftKey 才发送)。
   *  KaihongOS 2in1 + enterKeyType(Send): Shift+Enter 默认不换行而直接 onSubmit(华为 FAQ faqs-arkui-679),
   *  且注入键不带修饰位图 → 本地追踪 Shift Down/Up(O3-7 Index.onRootKey 同法), Enter Down 时若 Shift 按住: 插入 \n 并吞掉。 */
  private shiftHeld: boolean = false
  /** O3-8(Windows Composer.tsx L73-81): Ctrl 左/右本地追踪(KEY.CTRL_LEFT 2072 / KEY.CTRL_RIGHT 2073, 同 Index.trackModifier);
   *  换行模式下 Ctrl+Enter 发送。 */
  private ctrlHeld: boolean = false
  /** POL5b(model/FocusHandoff.ets chordInsertHotkey):Ctrl 上一次松开的时刻(Date.now()),0 = 没松开过。
   *  真键盘的字符经输入法提交,可能比 Ctrl 的松开晚几毫秒到 → 落笔之前按「此刻按着」或「刚松开不到 CHORD_INSERT_GRACE_MS」判。 */
  private ctrlUpAt: number = 0
  /** POL5b:Ctrl+V 的 V 按下过(带字母的组合键走按键回调,看得到)→ 紧接着的那次插入是粘贴,照常插入;用掉或下一次 Ctrl 按下时清。
   *  不然粘贴一个「/」会被当成 Ctrl+/(「/」「,」自己不走按键回调,见 onWillInsert)。 */
  private pasteArmed: boolean = false
  /** O3-8: Enter 键行为(设置·通用, AppStorage 'enterSends'; Windows localStorage 'hmh.enterSends', 默认 send) */
  @StorageProp('enterSends') enterSends: boolean = true
  private caret: number = 0
  // FIX-2c: @Prop input 在 KaihongOS 上不同步(父 @State input 变化时父 build 不重跑 → 子恒读初值: 发送钮恒暗、发送后不清空)。
  //   改 @Link 双向绑定(Sidebar.activeId 同法, 本平台实测可靠)。Windows Composer.tsx 受控 value={p.draft} 的等价物。
  @Link input: string
  @Prop canSend: boolean = false
  @Prop busy: boolean = false
  @Prop sending: boolean = false
  @Prop attachments: string[] = []
  /** LOC-F3g(Windows Composer.tsx L114 autoFocus):选择器一打开焦点就要落进搜索框 —— 这个平台上 defaultFocus 对后插入的节点不生效
   *  (取证机实测:打开后焦点仍在工具栏第一个按钮上, 直接打字进不了搜索框), 所以等它渲染出来再按 id 要焦点。 */
  @Prop @Watch('onAtOpenChange') atOpen: boolean = false
  @Prop atQuery: string = ''
  @Prop atHits: string[] = []
  @Prop atSearching: boolean = false
  @Prop atErr: string = ''
  @Prop demo: boolean = false
  @Prop noSession: boolean = false
  @Prop locale: string = 'zh'
  @State atHover: string = ''   // O3-6 F6: 结果行 hover(.fs-row:hover fill-tertiary)
  onInput: (v: string) => void = (v: string) => {}
  onSend: () => void = () => {}
  /** LOC-F2a(Windows Composer.tsx L44-45 noModel / setupModel): 没有可用的对话模型时卡下缘换成提示行; 「去配置」→ 父侧打开设置 */
  @Prop noModel: boolean = false
  onSetupModel: () => void = () => {}
  onStop: () => void = () => {}
  onToggleAt: () => void = () => {}
  onAtQuery: (v: string) => void = (v: string) => {}
  onAtSearch: () => void = () => {}
  onAtClose: () => void = () => {}
  onAtPick: (rel: string) => void = (rel: string) => {}
  onChipRemove: (rel: string) => void = (rel: string) => {}
  onUpload: () => void = () => {}
  onFolder: () => void = () => {}
  @StorageProp('themeRev') themeRev: number = 0
  /** FIX-4: 主题取值出口(方法体内读 this.themeRev → ArkUI 运行时把该属性登记为依赖; themeRev 变 → 此处重算)。
   *  根节点的 .opacity(themeRev) 挂钩不会传给子节点; getter 出口在本平台冷启动即崩(TypeError)——一律方法出口。 */
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }
  /** 发送钮的底色(LOC-F3h):禁用 = Windows composer.css L39 的 opacity 0.4 作用于整个钮、再合成到输入卡底色上。
   *  这个平台的 .opacity 是逐个节点叠(白箭头再按 40% 压到已变淡的圆上, 几乎看不见; 取证机无损截图: 箭头只比圆亮 19 级, Windows 62 级),
   *  所以不挂 opacity, 底色与图标色各自算不透明等效色。 */
  private sendBg(): string {
    return this.tc(this.canSend ? Th.c.accent : mix(Th.c.bgElevated, Th.c.accent, 0.4))
  }
  /** 发送钮的图标色:可用 = 白;禁用 = 白与输入卡底色四六开(浅色卡片是白的 → 仍是纯白, 与 Windows 相同;深色是灰) */
  private sendInk(): string {
    return this.tc(this.canSend ? Th.c.onAccent : mix(Th.c.bgElevated, Th.c.onAccent, 0.4))
  }
  @State focused: boolean = false
  /** LOC-F3g:引用选择器的搜索框有没有焦点(输入卡的焦点环看「输入区聚焦 或 搜索框聚焦」, 同 Windows .composer-card:focus-within) */
  @State atFocus: boolean = false
  /** LOC-3J: 「+」菜单开合(单一状态 = AppStorage, Index 根层据此渲染 ComposerMenu / 遮罩 / Esc 层)。
   *  @StorageLink: 开着再点「+」要关、Index closeMenus / closeLayer 也要关, 双向同一份。 */
  @StorageLink('composerMenuOpen') menuOpen: boolean = false
  /** LOC-3J: Index 根层 ComposerMenu 的 onPick → 'at' / 'upload' / 'folder' + 计数(同 sideCtxItems / sideCtxRev 的信号 + 计数做法)。
   *  LOC-3Jb: 只给「计数」挂 @Watch, 信号在回调里用 AppStorage.get 读(与 Index 的 menuRev / sideCtxRev / sideWsRev / tbRev 同一做法)。
   *  此前信号与计数各挂一个 @Watch → Index 先写信号再让计数加一, 回调跑两次, 搜索框开了又关。 */
  @StorageProp('composerMenuRev') @Watch('onMenuPick') menuPickRev: number = 0
  private taCtl: TextAreaController = new TextAreaController()
  /** POL5(model/FocusHandoff.ets):对话框(命令面板 / 快捷键面板 / 设置)打开时把焦点交出去 ——
   *  Index 打开它们时把 'inputHandoffRev' 加一, 这里让文字输入区退出编辑态(控制器的 stopEditing;这个平台上聚焦中的输入框
   *  只会这样失焦,新挂载节点的 defaultFocus 抢不走 —— 取证机 2027-01-01 23:05 实测:面板开了字还打进输入区)。
   *  焦点回不回来由 Index 决定:它打开之前读 'composerFocused'(这里在 onFocus / onBlur 里发布)。 */
  @StorageProp('inputHandoffRev') @Watch('onInputHandoff') handoffRev: number = 0

  /** POL5:Index 打开了对话框 → 退出编辑态, 把焦点让出来 */
  private onInputHandoff(): void {
    try { this.taCtl.stopEditing() } catch (e) { /* 忽略 */ }
  }

  /** LOC-3J: 根层菜单项被选 → 先关再执行(与原 menuRow.onClick 顺序一致), 仍调原来的回调 */
  private onMenuPick(): void {
    const id = AppStorage.get<string>('composerMenuPick') ?? ''
    if (id === '') { return }
    AppStorage.setOrCreate('composerMenuOpen', false)
    if (id === 'at') {
      this.onToggleAt()
    } else if (id === 'upload') {
      this.onUpload()
    } else if (id === 'folder') {
      this.onFolder()
    }
  }

  private L(key: string): string {
    return t(key, this.locale === 'en' ? 'en' : 'zh')
  }

  /** LOC-F3g(Windows .composer-card:focus-within):焦点在输入卡的任何一个输入框上 —— 文字输入区, 或引用选择器的搜索框 —— 卡片就有焦点环与大阴影 */
  private cardFocus(): boolean {
    return this.focused || this.atFocus
  }

  /** LOC-F3g(Windows Composer.tsx L114 autoFocus):选择器由关变开 → 把焦点交给搜索框。这个平台上 defaultFocus 对后插入的节点不生效
   *  (取证机实测:打开后焦点仍在工具栏第一个按钮上, 直接打字进不了搜索框); focusControl 在下一帧生效、节点没挂上时返回 false,
   *  所以隔 30ms 再试, 最多三次。 */
  private onAtOpenChange(): void {
    if (this.atOpen) {
      this.focusAtSearch(3)
    }
  }

  private focusAtSearch(tries: number): void {
    setTimeout(() => {
      let ok = false
      try { ok = focusControl.requestFocus('composer-at-search') } catch (e) { ok = false }
      if (!ok && tries > 1) {
        this.focusAtSearch(tries - 1)
      }
    }, 30)
  }

  /**
   * FIX-2(1) @Prop 数组安全读取: 每敲一字 → 父 @State input 变 → WorkspacePane 重跑 @Builder composer() 重构造
   *   ComposerOpts → 本组件 @Prop 进入 update 周期; KaihongOS 6.1.2 的 AceStateMgmt 在此窗口内 If 分支的 update func
   *   读 this.attachments 得 undefined(.hm-tmp/fix1b-hilog1.txt: Composer.ts rerender → TypeError length → RuntimeError 退出)。
   *   Windows 基准 Composer.tsx:125 同为 attachments.length > 0 条件渲染; 语义不变, 只对数组读取加运行时守卫。
   *   守卫写法用 Array.isArray(不用 ?? / 可选链): @Prop 声明为非可选 string[], ArkTS 严格模式对 undefined 合并报类型错。
   */
  private att(): string[] {
    return Array.isArray(this.attachments) ? this.attachments : []
  }

  private hits(): string[] {
    return Array.isArray(this.atHits) ? this.atHits : []
  }

  /** 同上, 字符串 @Prop: 实测装机后崩溃点移到 canSend() 的 this.input.trim(发送钮 Row elmtId 165) */
  private s(v: string | undefined): string {
    return typeof v === 'string' ? v : ''
  }

  build() {
    Column({ space: 8 }) {
      Stack({ alignContent: Alignment.BottomStart }) {
        // ---- 输入卡(.composer-card: pad 8 gap 8 r18) ----
        Column({ space: 8 }) {
          // 卡内顺序同 Windows Composer.tsx:引用选择器 → 附件 chip → 输入行(LOC-F3g:原先是 chip 行画在选择器上面)

          // v7 O3-6 F6 @ 引用选择器(Windows Composer.tsx L107-123 .att-picker: 搜索框 + 结果列表; 无标题/无搜索钮/无 ×)
          //   搜索框 placeholder「搜索工作区文件…(Esc 关闭)」, 输入即搜(queryChange → fsSearch); 结果 ≤12 行高 26
          //   (file 图标 accent + rel 等宽 12); 空态「无匹配(路径必须在工作区内)」仅 query 非空且无结果时显示
          //   LOC-F3g(按 Windows 的真实渲染逐项重对, 数字来自监督者 2026-12-12 的量取):搜索框 = .session-search(app.css L123-130),
          //   高 26、内边距 0 8、圆角 8; 静息 fill-secondary 底 + border 描边, 聚焦 bg-elevated + accent 描边 + 外圈 3px accent-fill。
          //   结果框的内边距放在内容列上(放在 Scroll 上时空列表只有 9 高, Windows 是 10); 行按内容宽, 最宽到结果框内宽。
          if (this.atOpen) {
            Column({ space: 6 }) {
              // Windows app.css L123-130 .session-search:高 26、内边距 0 8、圆角 8、callout;静息 fill-secondary 底 + border 描边,
              //   聚焦 bg-elevated + accent 描边 + 外圈 3px accent-fill(外圈画在盒子外面、不占布局位置, 同输入卡的焦点环)。
              //   LOC-F3g:原先是裸的 TextInput(高 28、圆角 6, 没有描边和聚焦态)。
              Stack({ alignContent: Alignment.Start }) {
                TextInput({ text: this.atQuery, placeholder: this.locale === 'en' ? 'Search workspace files… (Esc to close)' : '搜索工作区文件…(Esc 关闭)' })
                  .id('composer-at-search')   // LOC-F3g:选择器打开后按这个 id 把焦点交给搜索框(Windows Composer.tsx L114 autoFocus)
                  .accessibilityText(this.locale === 'en' ? 'Search workspace files' : '搜索工作区文件')   // Windows i18n attachSearchAria
                  .fontSize(Metrics.fontCallout)
                  .fontColor(this.tc(Th.c.label))
                  .placeholderColor(this.tc(Th.c.label3))
                  .placeholderFont({ size: Metrics.fontCallout })   // 这个平台上占位文字不跟输入框的字号(LOC-F3e 同一处坑)
                  .caretColor(this.tc(Th.c.accent))
                  .backgroundColor(Color.Transparent)
                  .border({ width: 0 })
                  .borderRadius(Metrics.radiusMd)
                  .padding({ top: 0, bottom: 0, left: 8, right: 8 })   // LOC-F3p:上下显式写 0(省略时这个平台的默认值很大,高度不足 32 的输入框文字会被上下裁掉)
                  .height(26)
                  .width('100%')
                  .onChange((v: string) => {
                    this.onAtQuery(v)
                  })
                  // Windows Composer.tsx: att-picker 的 Esc 关闭(TextInput 的 Esc 由 onKeyEvent 可收; Index/CmdkPanels 同法)
                  .onKeyEvent((e: KeyEvent): boolean => {
                    if (e.keyCode === KEY.ESC && e.type === KeyType.Down) {
                      this.onAtClose()
                      return true
                    }
                    return false
                  })
                  .onFocus(() => { this.atFocus = true })
                  .onBlur(() => { this.atFocus = false })
              }
              .width('100%')
              .height(26)
              .backgroundColor(this.tc(this.atFocus ? Th.c.bgElevated : Th.c.fillSecondary))
              .border({ width: 1, color: this.tc(this.atFocus ? Th.c.accent : Th.c.stroke) })
              .borderRadius(Metrics.radiusMd)
              .outline({ width: 3, color: this.atFocus ? this.tc(Th.c.accentFill) : Color.Transparent })
              if (this.atErr !== '') {
                Text(this.atErr).fontSize(Metrics.fontSubhead).fontColor(this.tc(Th.c.label2)).width('100%')
              }
              // 结果列表(.att-results: padding 5 圆角 10 fill-tertiary max-h 200)
              Scroll() {
                Column({ space: 0 }) {
                  ForEach(this.hits(), (rel: string) => {
                    Row({ space: 6 }) {
                      LucideIcon({ name: 'file', side: 16, color: this.tc(Th.c.accent) })
                        .margin({ right: 4 })   // Windows app.css L34 .hmh-icon-flow; 描边取默认的 1.75(Windows icons.tsx L128; 写 2 时墨量比 Windows 多 12%)
                      Text(rel)
                        .fontSize(Metrics.fontCode)
                        .lineHeight(Metrics.codeLH)   // Windows panels.css L41 .fs-row = text-code 12/18(两行时 42 = 3 + 18 + 18 + 3)
                        .fontColor(this.tc(Th.c.label))
                        .fontFamily(FontStack.mono)
                    }
                    // LOC-F3g:行按内容宽(Windows 的 .fs-row 是块级按钮, 宽随内容), 最宽到结果框内宽; 很长的路径换行, 不截断
                    .constraintSize({ minHeight: 26, maxWidth: '100%' })
                    .padding({ top: 3, left: 12, bottom: 3, right: 6 })
                    .borderRadius(Metrics.radiusSm)
                    .backgroundColor(this.atHover === rel ? this.tc(Th.c.fillTertiary) : Color.Transparent)
                    .onClick(() => {
                      this.onAtPick(rel)
                      // Windows Composer.tsx L96:点选之后焦点回到输入框(搜索框随选择器一起移除, 焦点会掉)
                      setTimeout(() => { focusControl.requestFocus('composer-input') }, 30)
                    })
                    .onHover((h: boolean) => { this.atHover = h ? rel : '' })
                  }, (rel: string) => rel)
                  // 空态(.empty-hint: label-secondary, padding space-lg, body 13)——仅 query 非空且无结果
                  if (this.atQuery.trim() !== '' && this.hits().length === 0 && !this.atSearching) {
                    Text(this.locale === 'en' ? 'No match (path must be inside the workspace)' : '无匹配(路径必须在工作区内)')
                      .fontSize(Metrics.fontBody)
                      .lineHeight(Metrics.bodyLH)   // Windows .empty-hint = body 13/16 + 内边距 16 = 48(不设行高时这里只有 15)
                      .fontColor(this.tc(Th.c.label2))
                      .width('100%')
                      .padding(16)
                  }
                }
                .width('100%')
                .alignItems(HorizontalAlign.Start)   // LOC-F3g:行靠左(Column 默认居中; Windows 的行是块级、靠左)
              }
              // LOC-F3g:空列表时这个平台上的 Scroll 只有 9 高(内边距 5 + 5 少了 1; Windows 是 10), 所以给它最小高度 = 两个内边距。
              //   内边距不能挪到内容列上 —— 试过:列里没有子节点时连内边距都不算, 整个 Scroll 塌成 0 高(取证机 2026-12-12 实测)。
              .constraintSize({ minHeight: Metrics.menuPad * 2, maxHeight: 200 })
              .width('100%')
              .padding(Metrics.menuPad)
              .backgroundColor(this.tc(Th.c.fillTertiary))
              .borderRadius(Metrics.radiusCard)
              .scrollable(ScrollDirection.Vertical)
              .scrollBar(BarState.Auto)
            }
            .padding({ left: 2, right: 2, top: 2, bottom: 0 })
            .width('100%')
          }

          // 附件 chips(Windows composer.css L57-69:.att-chips = flex wrap、间距 6、内边距 0 2; .att-chip = 高 22、内边距 0 4 0 9、圆角 full、
          //   fill-secondary 底、callout 12/15、间距 6:file 图标 12 label-secondary + 相对路径 + × 16)
          //   LOC-F3g:文字显示相对路径(Windows 是 a.rel; 原先只取文件名); 间距靠 Flex 自己的 space(横向与换行都是 6, 末行后面不留空)——
          //   原先每个 chip 带下外边距 6、容器再带下内边距 2, 单行时整块 30 高(Windows 22)。
          //   图标的描边都取 LucideIcon 的默认 1.75(Windows icons.tsx L128):同样的描边在这个平台上画出来的墨量与 Windows 相同
          //   (2026-12-12 取证机与 Windows 浅色主题各量了四个图标:写 2 比 Windows 重 12% ~ 15%, 写 2.25 重 30%)。
          if (this.att().length > 0) {
            Flex({ wrap: FlexWrap.Wrap, space: { main: LengthMetrics.vp(6), cross: LengthMetrics.vp(6) } }) {
              ForEach(this.att(), (rel: string) => {
                Row({ space: 6 }) {
                  LucideIcon({ name: 'file', side: 12, color: this.tc(Th.c.label2) })
                    .flexShrink(0)
                  Text(rel)
                    .fontSize(Metrics.fontCallout)
                    .lineHeight(Metrics.calloutLH)
                    .fontColor(this.tc(Th.c.label))
                    .flexShrink(1)   // chip 宽到 chip 行那么宽之后不再宽, 文字省略(Windows 的 chip 没有宽度上限, 很长的路径会折行、溢出 chip)
                    .maxLines(1)
                    .textOverflow({ overflow: TextOverflow.Ellipsis })
                  Row() {
                    LucideIcon({ name: 'x', side: 12, color: this.tc(Th.c.label2) })
                      .offset({ x: 4 })   // Windows composer.css L64-68:盒子 16、叉 12, 叉在盒子里左 6 上 2(浏览器给按钮的默认内边距 1px 6px, 内容放不下时按起始排), 比居中偏右 4
                  }
                  .width(16)
                  .height(16)
                  .flexShrink(0)
                  .justifyContent(FlexAlign.Center)
                  .accessibilityText(this.L('comp.chipAria').replace('{r}', rel))
                  .onClick(() => this.onChipRemove(rel))
                }
                .height(22)
                .constraintSize({ maxWidth: '100%' })   // Windows 的 chip 没有宽度上限(原先把文字封顶在 180 宽)
                .padding({ left: 9, right: 4 })
                .backgroundColor(this.tc(Th.c.fillSecondary))
                .borderRadius(Metrics.radiusFull)
              }, (rel: string) => rel)
            }
            .width('100%')
            .padding({ left: 2, right: 2 })
          }

          // ---- 输入行(.composer-row align-end gap 8): + | TextArea | 发送(运行中=注入) ----
          Row({ space: 8 }) {
            // 圆形 "+"(.composer-add: 28×28, fill-secondary / expanded fill-primary; disabled .4; 菜单: 引用工作区文件 / 上传文件 / 选择文件夹)
            Row() {
              LucideIcon({ name: 'plus', side: 16, color: this.tc(Th.c.label) })   // LOC-F3h:Windows Composer.tsx L148 固定是 plus、默认 16、描边 1.75
            }
            .width(28)
            .height(28)
            .justifyContent(FlexAlign.Center)   // LOC-F3h:图标在钮里居中(Windows composer.css L28-32 .composer-add / .composer-send justify-content: center; Row 的主轴默认靠左)
            .borderRadius(Metrics.radiusFull)
            .backgroundColor(this.tc(this.menuOpen ? Th.c.fillPrimary : Th.c.fillSecondary))
            .opacity(this.noSession ? 0.4 : 1)
            .margin({ bottom: 8 })
            .accessibilityText(this.L('comp.addAria'))
            .id('tip-composer-add')   // O3-13 parity: 输入区「+」(菜单按钮)
            .onHover((h: boolean) => { tipHover('tip-composer-add', this.L('comp.addAria'), h) })
            .onClick(() => {
              tipHide()
              if (!this.noSession) {
                this.toggleMenu()
              }
            })

            // 多行输入(textarea min-h 44 max-h 200 pad 12 2 body/20; POL1d 起无会话时也照常可输入), 自增高(不写死 height)
            TextArea({ text: this.s(this.input), controller: this.taCtl, placeholder: this.placeholder() })
              .id('composer-input')   // O3-13 parity: 任务输入框
              .fontSize(Metrics.fontBody)   // LOC-F3e: Windows .composer textarea = body 13(原先是 prose 15;英文占位文字在 15px 下折成两行, 把输入卡撑高 14)
              .lineHeight(20)   // Windows .composer textarea 自己写了 line-height 20px(不是 body 令牌的 16):每多一行高 20, 12 + 20 + 12 = 最小高度 44
              .fontColor(this.tc(Th.c.label))
              .placeholderColor(this.tc(Th.c.label3))
              .placeholderFont({ size: Metrics.fontBody })   // LOC-F3e:占位文字跟输入文字同字号(Windows ::placeholder 只改颜色)。不写时这个平台上占位文字用自己的默认字号(比 13 大), 英文占位在 416 宽里折成两行
              .caretColor(this.tc(Th.c.accent))
              .backgroundColor(Color.Transparent)
              .padding({ left: 2, right: 2, top: 12, bottom: 12 })   // Windows padding 12px 2px
              .borderRadius(Metrics.radiusSm)
              .constraintSize({ minHeight: 44, maxHeight: 200 })
              .onChange((v: string) => {
                this.onInput(v)
              })
              .enterKeyType(EnterKeyType.Send)
              .onSubmit(() => {
                // FIX-7 实机: TextArea 吞掉 Enter(自身 onKeyEvent 收不到 Down), 只能在 onSubmit 里分流。
                // O3-8(Windows Composer.tsx L73-81): 运行中 Enter / Ctrl+Enter 都是注入; 发送模式 Shift+Enter 换行;
                //   换行模式 Enter 换行、Ctrl+Enter 发送。判定抽 SettingsBiz.enterAction(单测覆盖)。
                if (enterAction(this.busy, this.enterSends, this.shiftHeld, this.ctrlHeld) === 'newline') {
                  this.insertNewline()
                  return
                }
                this.onSend()
              })
              .onTextSelectionChange((_s: number, e: number): void => { this.caret = e })
              // POL5b(取证机实测 2027-01-01 23:27–23:47):输入区聚焦时 Ctrl+/ 与 Ctrl+, 到不了按键回调 —— Ctrl 的 Down / Up 都到了
              //  组件与根容器,「/」「,」本身却被这个平台的文字输入当一次普通字符提交(onWillInsert 看得到, onKeyEvent 看不到;
              //  带着字母的组合键如 Ctrl+K 照常走按键事件)。所以在落笔之前拦:Ctrl 按着 + 插入的是「/」或「,」= 那两个快捷键,
              //  字不落进输入区,改成发信号给 Index(同 onRootKey 的开关)。别的按键、不带 Ctrl 的「/」「,」、粘贴照常插入。
              .onWillInsert((v: InsertValue): boolean => {
                if (this.pasteArmed) { this.pasteArmed = false; return true }   // 粘贴(Ctrl+V):照常
                if (this.shiftHeld) { return true }                               // Ctrl+Shift+7 之类的字符不算快捷键
                const sinceUp: number = Date.now() - this.ctrlUpAt
                const h = chordInsertHotkey(v.insertValue, this.ctrlHeld, sinceUp)
                if (h === '') { return true }
                AppStorage.setOrCreate('insertHotkey', h)
                AppStorage.setOrCreate('insertHotkeyRev', (AppStorage.get<number>('insertHotkeyRev') ?? 0) + 1)
                return false
              })
              .onKeyEvent((e: KeyEvent): boolean => {
                // Shift 2047/2048 · Ctrl 2072/2073(KEY.SHIFT_* / KEY.CTRL_*, 与 Index 同值)· V 2038(KEY.KEYCODE_V)
                if (e.keyCode === 2047 || e.keyCode === 2048) {
                  this.shiftHeld = e.type === KeyType.Down
                } else if (e.keyCode === 2072 || e.keyCode === 2073) {
                  this.ctrlHeld = e.type === KeyType.Down
                  if (this.ctrlHeld) { this.pasteArmed = false } else { this.ctrlUpAt = Date.now() }
                } else if (e.keyCode === 2038 && e.type === KeyType.Down && this.ctrlHeld) {
                  this.pasteArmed = true
                }
                return false
              })
              .onFocus(() => {
                this.focused = true
                AppStorage.setOrCreate('composerFocused', true)   // POL5:Index 打开对话框之前读它, 决定关掉之后焦点还到这儿
              })
              .onBlur(() => {
                this.focused = false
                AppStorage.setOrCreate('composerFocused', false)
              })
              .layoutWeight(1)

            // 圆形 prominent 发送钮(.composer-send: arrow-up, 28×28 margin-bottom 8, accent/on-accent, disabled .4)。
            //   Windows Composer.tsx: busy 时仍是 arrow-up(aria inject, 点击 inject())——**无停止钮**, 停止在工具栏。
            Row() {
              LucideIcon({ name: 'arrow-up', side: 16, color: this.sendInk() })   // LOC-F3h:Windows Composer.tsx L170 默认 16、描边 1.75; 禁用态见 sendInk
            }
            .width(28)
            .height(28)
            .justifyContent(FlexAlign.Center)   // LOC-F3h:同「+」钮
            .borderRadius(Metrics.radiusFull)
            .margin({ bottom: 8 })
            .linearGradient(Th.solid(this.sendBg()))   // LOC-F3h:不挂 .opacity —— 这个平台逐节点叠, 白箭头会被压淡; 见 sendBg
            .accessibilityText(this.L(this.busy ? 'comp.inject' : 'comp.sendAria'))
            .id('tip-composer-send')   // O3-13 parity: 发送
            .onHover((h: boolean) => { tipHover('tip-composer-send', this.L(this.busy ? 'comp.inject' : 'comp.sendAria'), h) })
            .onClick(() => {
              tipHide()
              if (this.canSend) {
                this.onSend()
              }
            })
          }
          .width('100%')
          .alignItems(VerticalAlign.Bottom)
        }
        .width('100%')
        .padding({ left: 8, right: 8, top: 8, bottom: 8 })
        .backgroundColor(this.tc(Th.c.bgElevated))
        .borderRadius(18)
        // focus-within: 0 0 0 3px accent-fill(焦点环, 无描边)+ shadow-lg; 否则 shadow-sm
        // LOC-F3e:焦点环用 outline(画在盒子外面、不占布局位置)。原先是 3px 的 border(未聚焦透明、聚焦着色):ArkUI 的 border 占布局位置,
        //   卡片因此比 Windows 高 6、内容区左右各窄 3(取证机实测:卡片 66 对 60,输入区 410 对 416)。
        .outline({ width: 3, color: this.cardFocus() ? this.tc(Th.c.accentFill) : Color.Transparent })
        .shadow(this.cardFocus()
          ? { radius: Th.shadow('lg').radius, color: Th.shadow('lg').color, offsetX: 0, offsetY: Th.shadow('lg').offsetY } as ShadowOptions
          : { radius: Th.shadow('sm').radius, color: Th.shadow('sm').color, offsetX: 0, offsetY: Th.shadow('sm').offsetY } as ShadowOptions)
        .opacity(this.themeRev >= 0 ? 1 : 1)

        // LOC-3J: 「+」菜单已挪到 Index 根层渲染(components/ComposerMenu.ets, zIndex 200, 与透明遮罩 / Esc 层同一机制);
        //   原先画在这里的自绘菜单只在输入卡内部比层级, 被页面遮罩 / 其它菜单盖住且不受浮层体系管理。
      }
      .width('100%')

      if (this.noModel) {
        // LOC-F2a(Windows .composer-alert, WPROV1 §5.3): 没有可用对话模型 → footnote 的位置换成一行居中的提示:
        //   triangle-alert 12(orangeText)+ comp.noModel + 小号描边钮 comp.goSetup(发不出去, 键盘提示没有意义)
        Row({ space: 6 }) {
          LucideIcon({ name: 'triangle-alert', side: 12, color: this.tc(Th.c.orangeText) })
          Text(this.L('comp.noModel'))
            .fontSize(Metrics.fontCallout)   // LOC-F3e: Windows .composer-alert = callout 12 / 15, 文字用 label(只有图标是橙色);原先是 footnote 10 + 橙色
            .lineHeight(Metrics.calloutLH)
            .fontColor(this.tc(Th.c.label))
          Button(this.L('comp.goSetup'))
            .fontSize(Metrics.fontCallout)
            .fontColor(this.tc(Th.c.label))
            .height(Metrics.controlHSm)
            .padding({ left: 8, right: 8, top: 0, bottom: 0 })
            .borderRadius(Metrics.radiusSm)
            .backgroundColor(this.tc(Th.c.bgElevated))
            .border({ width: 1, color: this.tc(Th.c.stroke) })
            .onClick(() => { this.onSetupModel() })
            .id('composer-setup-model')   // LOC-F2a: 「去配置」钮(取证 / 自检锚点)
        }
        .width('100%')
        .justifyContent(FlexAlign.Center)
        .alignItems(VerticalAlign.Center)
        .padding({ bottom: 2 })
        .id('composer-no-model')   // LOC-F2a: 提示行(整行)
      } else {
      // 卡下缘 footnote(.composer-hint: 居中 footnote label-secondary pad-b 2; busy ? hintBusy : enterSends ? hintEnterSend : hintCtrlEnter)
      Text(this.L(this.busy ? 'comp.hintBusy' : (this.enterSends ? 'comp.hint' : 'comp.hintNewline')))
        .fontSize(Metrics.fontFootnote)
        .lineHeight(Metrics.footnoteLH)   // LOC-F3e: Windows .composer-hint = footnote 10/13 + 下内边距 2 = 15(不设行高时这里只有 12, 整体比 Windows 少 1)
        .fontColor(this.tc(Th.c.label2))
        .textAlign(TextAlign.Center)
        .padding({ bottom: 2 })
        .width('100%')
      }
    }
    .width('100%')
    // .composer pad 12 16 6(Windows 原值); 原 bottom 14 的阴影余量改由 card shadow offsetY 8 容纳
    .padding({ left: 16, right: 16, top: 12, bottom: 6 })
    .flexShrink(0)
    .hitTestBehavior(HitTestMode.Default)
  }

  /** LOC-3J:「+」钮点击 —— 开着 → 关; 没开 → 取钮位置交给 Index 根层, 再置开。
   *  TipAnchor.byId 取到的 x / y 是「窗口内」坐标(原点 = 窗口顶, 含系统标题栏 DecorBar); Index 根层菜单的 .position 相对
   *  内容区根 p-root(标题栏之下)—— 所以要减去 p-root 自己的窗口内偏移(本机标题栏 37, x 偏移 0; 不写死, 窗口形态变了也对)。
   *  菜单左 = 钮左; 菜单底 = 钮顶 - 6; 菜单顶 = 钮顶 - 6 - 76(O3-17 的位置关系原样搬过来, 三项 bounds 不变)。 */
  private toggleMenu(): void {
    if (this.menuOpen) {
      AppStorage.setOrCreate('composerMenuOpen', false)
      return
    }
    const a = TipAnchor.byId('tip-composer-add')
    if (a === null) {
      return
    }
    const root = TipAnchor.byId('p-root')
    const offX = root === null ? 0 : root.x
    const offY = root === null ? 0 : root.y
    tipHide()
    AppStorage.setOrCreate('composerMenuX', a.x - offX)
    AppStorage.setOrCreate('composerMenuY', a.y - MENU_GAP - MENU_H - offY)
    AppStorage.setOrCreate('composerMenuOpen', true)
  }

  /** 在光标处插入 \n 并把光标移到下一行(不改发送状态) */
  private insertNewline(): void {
    const cur = this.s(this.input)
    const at = Math.min(this.caret, cur.length)
    this.onInput(cur.slice(0, at) + '\n' + cur.slice(at))
    this.caret = at + 1
    setTimeout((): void => { try { this.taCtl.caretPosition(this.caret) } catch (err) { /* 忽略 */ } }, 0)
  }

  /** placeholder 三态(Windows Composer.tsx L57: busy phBusy / enterSends phEnterSend / 否则 phCtrlEnter); 无会话时与平常同一句
   *  (Windows POL1d: 空状态下直接打字、发送即新建会话; 从前的 phNoSession「先新建会话」随之取消); demo 为本平台特有 */
  private placeholder(): string {
    if (this.busy) {
      return this.L('comp.phBusy')
    }
    // FIX-19: demo mode uses the normal placeholder (Windows Composer.tsx L57 has no demo branch; the demo chain runs)
    return this.L(this.enterSends ? 'comp.phEnterSend' : 'comp.phCtrlEnter')
  }

}
