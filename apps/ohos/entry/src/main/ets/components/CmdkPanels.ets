/**
 * v7 O3-7 命令面板(Ctrl+K)/ 快捷键面板(Ctrl+/)(双端 1:1 对照表 §1-F F4/F5)
 * 基准: Windows components/CommandPalette.tsx L30-151 + panels.css L123-154
 *   - 全屏 scrim(z100, 点遮罩关) + 距顶 20vh 居中面板: 宽 560 / max-h 60vh / 圆角 12 / 玻璃 + 阴影 + 0.98→1 淡入
 *   - 面板 = 搜索行(高 46: search 图标 + 输入框「输入命令…」+ 右侧 Esc 键帽)+ 结果(分组标题 + 条目: 图标 + 文案 + 键帽)
 *     + 底注「↑ ↓ 选择 · Enter 执行 · Esc 关闭」; 空命中「没有匹配的命令」
 *   - ↑↓ 环绕移动高亮, Enter 执行(先关后执行, Windows L63-67), Esc 由 Index 的层栈统一处理
 *   - 快捷键面板: 同皮, 宽 480, 标题 + 12 行(说明 + 右侧键帽)
 * 独立 @Component(本平台 @Builder 不随 @State 重跑): query / active / hover 全部自持。
 */
import { Th, Metrics, Motion } from '../theme/Theme'
import { t } from '../model/I18n'
import { LucideIcon } from './LucideIcon'
import { Cmd, CmdSection, buildCommands, filterCmds, groupCmds, flattenSections, moveCursor, clampCursor,
  shortcutRows, ShortcutRow, KEY } from '../model/Cmdk'

/** 文案出口(方法体内读 locale → 登记依赖; 带参 @Builder 在本平台不可靠, 用方法) */
function L(key: string, locale: string): string {
  return t(key, locale === 'en' ? 'en' : 'zh')
}

@Component
export struct CommandPalette {
  @Prop @Watch('onOpen') open: boolean = false
  @Prop locale: string = 'zh'
  @Prop winW: number = 1280
  @Prop winH: number = 644
  @StorageProp('themeRev') themeRev: number = 0
  @StorageProp('transRev') transRev: number = 0
  /** 执行回调: Index 分发(new-session / stop / toggle-sidebar / toggle-inspector / open-settings / open-shortcuts / tab:<id>) */
  onRun: (id: string) => void = (_id: string): void => {}
  onClose: () => void = (): void => {}
  @State query: string = ''
  @State active: number = 0
  /** FIX-7(Windows CommandPalette.tsx L61 scrollIntoView nearest): 光标项滚入可视区(↑ 从首条绕到末条「上下文:仓库」此前被 maxHeight 裁掉不可见) */
  @State @Watch('onCursorChange') cursorRev: number = 0
  private listScroller: Scroller = new Scroller()
  private listH: number = 0
  private inputCtl: TextInputController = new TextInputController()
  private opened: boolean = false

  /** POL5(model/FocusHandoff.ets;Windows ui/dialog.ts useDialogFocus:打开时聚焦面板里的搜索框):
   *  输入区 / 侧栏搜索框聚焦时打开的面板拿不到焦点 —— 聚焦中的输入框不会被新节点的 defaultFocus 抢走, Index 打开面板前已先让它
   *  退出编辑态(AppStorage inputHandoffRev), 这里挂上之后主动把焦点请进搜索框。节点要下一帧才在, 所以晚一点再要;
   *  要不到(节点还没挂上时返回 false)再试一次。取证机实测(2027-01-01 23:05):不做这一步, Ctrl+K 之后打的字进了面板背后的输入区。 */
  aboutToAppear(): void {
    this.focusSearch(2)
  }

  private focusSearch(tries: number): void {
    setTimeout((): void => {
      let ok = false
      try { ok = focusControl.requestFocus('tip-cmdk-search') } catch (e) { ok = false }
      if (!ok && tries > 1) { this.focusSearch(tries - 1) }
    }, 40)
  }

  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }

  /** open 由 false→true(@Watch): 全新搜索(Windows L59 setQuery('') setActive(0)) + 聚焦输入框 */
  private onOpen(): void {
    if (this.open && !this.opened) {
      this.opened = true
      this.query = ''
      this.active = 0
      try { this.listScroller.scrollTo({ xOffset: 0, yOffset: 0 }) } catch (e) { /* 忽略 */ }
      setTimeout(() => {
        try { this.inputCtl.caretPosition(0) } catch (e) { /* 忽略 */ }
      }, 30)
    } else if (!this.open && this.opened) {
      this.opened = false
    }
  }

  private hits(): Cmd[] {
    return filterCmds(buildCommands((k: string): string => L(k, this.locale),
      (tabId: string): string => L('dock.' + (tabId === 'repos' ? 'tabRepo' : tabId === 'diff' ? 'tabDiff' : tabId === 'evidence' ? 'tabEvidence' : tabId === 'logs' ? 'tabLogs' : tabId === 'remote' ? 'tabRemote' : tabId), this.locale)), this.query)
  }

  private sections(): CmdSection[] {
    return groupCmds(this.hits(), (g: string): string => L(g === 'session' ? 'cmdk.groupSession' : (g === 'inspector' ? 'cmdk.groupInspector' : 'cmdk.groupView'), this.locale))
  }

  private ordered(): Cmd[] {
    return flattenSections(this.sections())
  }

  private cursor(): number {
    return clampCursor(this.active, this.ordered().length)
  }

  private run(c: Cmd | null): void {
    if (c === null) {
      return
    }
    this.onClose()
    this.onRun(c.id)
  }

  /** 光标项不在可视区 → 按最近边滚动(scrollIntoView block:'nearest' 等价; 列表 padding 6) */
  private onCursorChange(): void {
    if (this.listH <= 0) { return }
    // 行高固定 30、分节标题实机量得 25(含 padding); 直接按扁平序号算 y, 不依赖 onAreaChange 的坐标系(实测 Scroll 内 position 非全局)
    const i = this.cursor()
    let y = 6
    let k = 0
    for (const sec of this.sections()) {
      y += 25
      for (let j = 0; j < sec.items.length; j++) {
        if (k === i) {
          const cur = this.listScroller.currentOffset().yOffset
          if (y - cur < 0) {
            this.listScroller.scrollTo({ xOffset: 0, yOffset: y })
          } else if (y + 30 - cur > this.listH) {
            this.listScroller.scrollTo({ xOffset: 0, yOffset: y + 30 - this.listH })
          }
          return
        }
        y += 30
        k++
      }
    }
  }

  /** 键盘(Windows L69-74 + useEscapeLayer L22): ↓↑ 环绕, Enter 执行, Esc 关面板(一次)。返回 true 吞掉。
   *  FIX-12(②): 平台实证(FIX-10 第 3 项同款) TextInput 聚焦时 Esc 被输入组件消费成失焦、不冒泡到面板根 / Index 根 →
   *  搜索框与面板根共用本函数, Esc 直接 onClose。层栈不变: 面板叠在 ⋯ 菜单上时只关面板(Index cmdkOpen=false), 菜单保留。 */
  private onKey(e: KeyEvent): boolean {
    if (e.type !== KeyType.Down) {
      return false
    }
    if (e.keyCode === KEY.ESC) {
      this.onClose()
      return true
    }
    const n = this.ordered().length
    if (e.keyCode === KEY.DOWN) {
      this.active = moveCursor(this.cursor(), 1, n)
      this.cursorRev++
      return true
    } else if (e.keyCode === KEY.UP) {
      this.active = moveCursor(this.cursor(), -1, n)
      this.cursorRev++
      return true
    } else if (e.keyCode === KEY.ENTER) {
      const list = this.ordered()
      const c = this.cursor() < list.length ? list[this.cursor()] : null
      this.run(c)
      return true
    }
    return false
  }

  private isOn(c: Cmd): boolean {
    return this.indexOf(c) === this.cursor()
  }

  private indexOf(c: Cmd): number {
    const list = this.ordered()
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === c.id) {
        return i
      }
    }
    return -1
  }

  build() {
    Stack({ alignContent: Alignment.Top }) {
      Rect()
        .width(this.winW + 240)
        .height(this.winH + Metrics.toolbarH)
        .fill(this.tc(Th.c.bgScrim))
        .position({ x: -240, y: 0 })
        .hitTestBehavior(HitTestMode.Default)
        .opacity(this.themeRev >= 0 ? 1 : 1)
        .onClick((): void => this.onClose())
      Column({ space: 0 }) {
        Row({ space: 8 }) {
          LucideIcon({ name: 'search', side: 16, color: this.tc(Th.c.label2) })
          TextInput({ placeholder: L('cmdk.placeholder', this.locale), text: this.query, controller: this.inputCtl })
            .id('tip-cmdk-search')   // O3-14 parity: 名字 = Windows cmdk.searchAria(表)
            .fontSize(Metrics.fontProse)
            .fontColor(this.tc(Th.c.label))
            .placeholderColor(this.tc(Th.c.label3))
            .placeholderFont({ size: Metrics.fontProse })
            .backgroundColor(Color.Transparent)
            .border({ width: 0 })
            .padding({ top: 0, bottom: 0, left: 0, right: 0 })   // LOC-F3p:上下显式写 0(省略时这个平台的默认值很大,高度不足 32 的输入框文字会被上下裁掉)
            .height('100%')
            .layoutWeight(1)
            .defaultFocus(true)
            .accessibilityText(L('cmdk.searchAria', this.locale))
            // FIX-7 实机: 面板打开时焦点仍在工具栏 tip-stop(defaultFocus 被抢), 且 TextInput 获焦后 ↑↓ Enter 不冒泡到面板根 → 这里自己消费
            .onKeyEvent((e: KeyEvent): boolean => { return this.onKey(e) })
            .onChange((v: string) => {
              this.query = v
              this.active = 0
              try { this.listScroller.scrollTo({ xOffset: 0, yOffset: 0 }) } catch (e) { /* 忽略 */ }
            })
          Text('Esc')
            .fontSize(Metrics.fontBody)
            .lineHeight(Metrics.bodyLH)   // FIX-30: 13/16 = Windows --hmh-text-body(panels.css L154 .shortcut-key 的 font 简写无效, 继承 .cmdk-item L141 / .shortcut-row L152 的 body); 12 号字比 Windows 窄约 10%
            // FIX-28: 键帽不加 fontFamily。Windows panels.css L154 .shortcut-key 虽写 font-mono, 但基准导出
            //   "Ctrl + K" 键帽宽 46(= sans 度量; 代码块 26 字符 174 才是等宽度量) → 照 Windows 实测: 键帽用正文字体。
            .padding({ left: 6, right: 6, top: 1, bottom: 1 })
            .borderRadius(5)
            .backgroundColor(this.tc(Th.c.fillSecondary))
            .flexShrink(0)
        }
        .width('100%')
        .height(46)
        .padding({ left: 12, right: 12 })
        .border({ width: { bottom: 0.5 }, color: this.tc(Th.c.separator) })
        .alignItems(VerticalAlign.Center)
        Scroll(this.listScroller) {
          Column({ space: 0 }) {
            if (this.hits().length === 0) {
              Text(L('cmdk.noMatches', this.locale))
                .fontSize(Metrics.fontBody)
                .fontColor(this.tc(Th.c.label2))
                .padding(14)
                .width('100%')
                .textAlign(TextAlign.Center)
            }
            ForEach(this.sections(), (sec: CmdSection) => {
              Column({ space: 0 }) {
                // O3-17: Windows .cmdk-group-title padding 8px 8px 3px 由 Column 承担上/左/右, Text 只留下 3 → dump 的 Text 外框 y 与 Windows 内容框一致
                Text(sec.title)
                  .id('cmdk-group')   // O3-14 parity: 组标题 = Windows role="group" aria-label
                  .fontSize(Metrics.fontSubhead)
                  .fontWeight(600)
                  .lineHeight(Metrics.subheadLH)   // O3-17: subheadline 11/14, ArkUI 11 号字默认行高 13 → 每组少 1px 累积
                  .fontColor(this.tc(Th.c.label2))
                  .padding({ left: 8, right: 8, bottom: 3 })
                  .width('100%')
                ForEach(sec.items, (c: Cmd) => {
                  Row({ space: 8 }) {
                    LucideIcon({ name: c.icon, side: 16, color: this.isOn(c) ? this.tc(Th.c.onAccent) : this.tc(Th.c.label2) })
                    Text(c.label)
                      .fontSize(Metrics.fontBody)
                      .fontColor(this.isOn(c) ? this.tc(Th.c.onAccent) : this.tc(Th.c.label))
                      .layoutWeight(1)
                      .maxLines(1)
                      .textOverflow({ overflow: TextOverflow.Ellipsis })
                    if (c.shortcut !== '') {
                      Text(c.shortcut)
                        .fontSize(Metrics.fontBody)
                        .lineHeight(Metrics.bodyLH)   // FIX-30: 13/16 = Windows --hmh-text-body(panels.css L154 .shortcut-key 的 font 简写无效, 继承 .cmdk-item L141 / .shortcut-row L152 的 body); 12 号字比 Windows 窄约 10%
                        // FIX-28: 键帽不加 fontFamily。Windows panels.css L154 .shortcut-key 虽写 font-mono, 但基准导出
                        //   "Ctrl + K" 键帽宽 46(= sans 度量; 代码块 26 字符 174 才是等宽度量) → 照 Windows 实测: 键帽用正文字体。
                        .fontColor(this.isOn(c) ? this.tc(Th.c.onAccent) : this.tc(Th.c.label2))
                        .padding({ left: 6, right: 6, top: 1, bottom: 1 })
                        .borderRadius(5)
                        .backgroundColor(this.isOn(c) ? this.tc(Th.c.onAccentKbd) : this.tc(Th.c.fillSecondary))
                        .flexShrink(0)
                    }
                  }
                  .width('100%')
                  .height(30)
                  .padding({ left: 8, right: 8 })
                  .borderRadius(Metrics.radiusMd)
                  .alignItems(VerticalAlign.Center)
                  .accessibilityText(c.label)
                  .linearGradient(Th.solid(this.isOn(c) ? this.tc(Th.c.accent) : Color.Transparent))
                  .onHover((h: boolean) => { if (h) { this.active = this.indexOf(c) } })
                  .onClick((): void => { this.run(c) })
                }, (c: Cmd) => c.id)
              }
              .width('100%')
              .padding({ top: 8 })   // O3-17: 组标题上留白(Windows .cmdk-group-title padding-top 8); 左右 8 留在 Text, 选项不缩进
            }, (sec: CmdSection) => sec.group)
          }
          .width('100%')
        }
        .width('100%')
        .layoutWeight(1)
        .constraintSize({ minHeight: 0 })
        .padding(6)
        .scrollBar(BarState.Auto)
        .align(Alignment.Top)
        .onAreaChange((_o: Area, n: Area): void => { this.listH = Number(n.height) })
        // O3-17: 按 Windows 结构 .cmdk-foot(容器: padding 6 12 + border-top) > 文字 → dump 的 Text bounds = 内容框, 与 Windows 同口径
        Row() {
          Text(L('cmdk.hints', this.locale))
            .fontSize(Metrics.fontFootnote)
            .lineHeight(Metrics.footnoteLH)   // O3-17: footnote 10/13
            .fontColor(this.tc(Th.c.label2))
        }
        .width('100%')
        .padding({ left: 12, right: 12, top: 6, bottom: 6 })
        .border({ width: { top: 0.5 }, color: this.tc(Th.c.separator) })
        .alignItems(VerticalAlign.Top)
      }
      .width(Math.min(560, this.winW - 32))
      .id('p-palette')   // O3-13 parity: 命令面板
      .constraintSize({ maxHeight: Math.floor((this.winH + Metrics.toolbarH) * 0.6) })
      .backgroundColor(this.tc(Th.glassFloat()))
      .backdropBlur(24)
      .borderRadius(Metrics.radiusLg)
      .clip(true)
      .border({ width: 0.5, color: this.tc(Th.c.glassStroke) })   // FIX-41: 令牌, 值不变(浅 #1a000000 / 深 #1affffff)
      .shadow({ radius: 32, color: '#22000000', offsetY: 12 })
      .position({ x: (this.winW - Math.min(560, this.winW - 32)) / 2, y: Math.floor((this.winH + Metrics.toolbarH) * 0.2) })
      .onKeyEvent((e: KeyEvent): boolean => this.onKey(e))
      .opacity(this.themeRev >= 0 ? 1 : 1)
      .opacity(this.transRev >= 0 ? 1 : 1)
      .transition(TransitionEffect.OPACITY.combine(TransitionEffect.scale({ x: 0.98, y: 0.98 }))
        .animation({ duration: Th.dur(Motion.base), curve: Motion.easeOut }))
    }
    .width(this.winW)
    .height(this.winH + Metrics.toolbarH)
    .hitTestBehavior(HitTestMode.Transparent)
  }
}

/** 快捷键面板(Windows ShortcutsPanel L131-151): 同皮, 宽 480, 标题 + 12 行 */
@Component
export struct ShortcutsPanel {
  @Prop open: boolean = false
  @Prop locale: string = 'zh'
  @Prop winW: number = 1280
  @Prop winH: number = 644
  @StorageProp('themeRev') themeRev: number = 0
  @StorageProp('transRev') transRev: number = 0
  onClose: () => void = (): void => {}

  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }

  build() {
    Stack({ alignContent: Alignment.Top }) {
      Rect()
        .width(this.winW + 240)
        .height(this.winH + Metrics.toolbarH)
        .fill(this.tc(Th.c.bgScrim))
        .position({ x: -240, y: 0 })
        .hitTestBehavior(HitTestMode.Default)
        .opacity(this.themeRev >= 0 ? 1 : 1)
        .onClick((): void => this.onClose())
      Column({ space: 0 }) {
        // 标题(Windows .cmdk-head: padding 12 14 6 · headline · label); O3-17: 容器承担 padding, Text bounds = 内容框
        Row() {
          Text(L('sc.title', this.locale))
            .fontSize(Metrics.fontHeadline)
            .fontWeight(FontWeight.Bold)
            .lineHeight(Metrics.headlineLH)   // O3-17: headline 13/16
            .fontColor(this.tc(Th.c.label))
        }
        .width('100%')
        .padding({ left: 14, right: 14, top: 12, bottom: 6 })
        .alignItems(VerticalAlign.Top)
        Scroll() {
          Column({ space: 0 }) {
            ForEach(shortcutRows((k: string): string => L(k, this.locale)), (r: ShortcutRow) => {
              Row({ space: 16 }) {
                Text(r.d)
                  .fontSize(Metrics.fontBody)
                  .fontColor(this.tc(Th.c.label))
                  .layoutWeight(1)
                  .maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis })
                Text(r.k)
                  .fontSize(Metrics.fontBody)
                  .lineHeight(Metrics.bodyLH)   // FIX-30: 13/16 = Windows --hmh-text-body(panels.css L154 .shortcut-key 的 font 简写无效, 继承 .cmdk-item L141 / .shortcut-row L152 的 body); 12 号字比 Windows 窄约 10%
                  // FIX-28: 键帽不加 fontFamily。Windows panels.css L154 .shortcut-key 虽写 font-mono, 但基准导出
                  //   "Ctrl + K" 键帽宽 46(= sans 度量; 代码块 26 字符 174 才是等宽度量) → 照 Windows 实测: 键帽用正文字体。
                  .fontColor(this.tc(Th.c.label2))
                  .padding({ left: 6, right: 6, top: 1, bottom: 1 })
                  .borderRadius(5)
                  .backgroundColor(this.tc(Th.c.fillSecondary))
                  .flexShrink(0)
              }
              .width('100%')
              .height(30)
              .padding({ left: 8, right: 8 })
              .borderRadius(Metrics.radiusSm)
              .alignItems(VerticalAlign.Center)
              .justifyContent(FlexAlign.SpaceBetween)
            }, (r: ShortcutRow) => r.k)
          }
          .width('100%')
        }
        .width('100%')
        .layoutWeight(1)
        .constraintSize({ minHeight: 0 })
        .padding({ left: 6, right: 6, top: 4, bottom: 8 })
        .scrollBar(BarState.Auto)
        .align(Alignment.Top)
      }
      .width(Math.min(480, this.winW - 32))
      .id('p-shortcuts')   // O3-13 parity: 快捷键面板
      .constraintSize({ maxHeight: Math.floor((this.winH + Metrics.toolbarH) * 0.6) })
      .backgroundColor(this.tc(Th.glassFloat()))
      .backdropBlur(24)
      .borderRadius(Metrics.radiusLg)
      .clip(true)
      .border({ width: 0.5, color: this.tc(Th.c.glassStroke) })
      .opacity(this.themeRev >= 0 ? 1 : 1)
      .opacity(this.transRev >= 0 ? 1 : 1)
      .shadow({ radius: 32, color: '#22000000', offsetY: 12 })
      .position({ x: (this.winW - Math.min(480, this.winW - 32)) / 2, y: Math.floor((this.winH + Metrics.toolbarH) * 0.2) })
      .transition(TransitionEffect.OPACITY.combine(TransitionEffect.scale({ x: 0.98, y: 0.98 }))
        .animation({ duration: Th.dur(Motion.base), curve: Motion.easeOut }))
    }
    .width(this.winW)
    .height(this.winH + Metrics.toolbarH)
    .hitTestBehavior(HitTestMode.Transparent)
  }
}
