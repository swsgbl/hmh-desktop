/**
 * v7 O3-10 E3 代码块(基准 W3 15f63cf components/stream/markdown.tsx CodeBlock + stream.css L35-50):
 *   .code-block(margin 8 0) > button.code-copy(absolute top 6 right 6, 24×24, r6, bg-elevated, shadow-sm, label-secondary, copy 图标 12)
 *   + pre.turn-code(margin 0, pad 10×12, max-h 320 内滚动, pre 不换行, bg-code r8, mono 12/18, label 色)。
 *   Toast = codeCopied「已拷贝代码」。
 * FIX-33(E3): 拷贝钮默认 opacity 0(点不到), 鼠标停在代码块上 / 钮自己获焦 → opacity 1 可点, 过渡 --hmh-dur-fast(= Windows stream.css L40-50)。
 *   会话行的悬停钮(FIX-29)已照 Windows 做成平时透明, 代码块不另用一套标准; 触屏长按代码文字走系统选择菜单(copyOption LocalDevice)。
 *   节点与 .id('tip-code-copy') 常驻(结构导出读得到), 只切透明度与命中。
 */
import { Th, Metrics, FontStack, Motion } from '../../theme/Theme'
import { LucideIcon } from '../LucideIcon'
import { toast } from '../Toast'
import { t } from '../../model/I18n'
import { pasteboard } from '@kit.BasicServicesKit'

@Component
export struct CodeBlock {
  @Prop code: string = ''
  @Prop lang: string = ''
  @Prop gapBefore: number = 8   // O3-17: 与前块的间距由 MarkdownView 按折叠语义算好传入(自身不再设 bottom)
  @Prop locale: string = 'zh'
  @State hovered: boolean = false   // FIX-33: 鼠标停在代码块上 → 拷贝钮显现
  @State focused: boolean = false   // FIX-33: 钮自己获焦 → 显现(Windows .code-copy:focus-visible)
  @State copyHover: boolean = false   // LOC-F3h:指针在拷贝钮自己上(Windows stream.css L46 .code-copy:hover → 图标 label)
  @StorageProp('themeRev') themeRev: number = 0
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }

  /** FIX-33: 钮可见 = 代码块悬停 或 钮获焦(Windows .code-block:hover .code-copy, .code-copy:focus-visible) */
  private shown(): boolean {
    return this.hovered || this.focused
  }

  build() {
    Stack({ alignContent: Alignment.TopEnd }) {
      // 复制钮先声明(FIX-22: 结构导出顺序对齐 Windows a11y 树「拷贝代码」在代码文本之前); zIndex(1) 保证仍盖在代码上
      // 复制钮: 24×24 r6 bg-elevated shadow-sm, copy 图标 12; FIX-33: 平时透明且点不到, 悬停代码块 / 获焦才显现
      Row() {
        LucideIcon({ name: 'copy', side: 12, color: this.tc(this.copyHover ? Th.c.label : Th.c.label2) })   // LOC-F3h:Windows markdown.tsx L43 固定是 copy; .code-copy 底色 label-secondary、悬停 label
      }
      .width(24)
      .height(24)
      .justifyContent(FlexAlign.Center)
      .borderRadius(Metrics.radiusSm)
      .backgroundColor(this.tc(Th.c.bgElevated))
      .border({ width: 1, color: this.tc(Th.c.stroke) })   // FIX-40: Windows 0.5px 描边 → 1px 满色; 半透明 0.5 宽在 KaihongOS 被抗锯齿摊淡
      .shadow({ radius: 4, color: '#14000000', offsetX: 0, offsetY: 1 } as ShadowOptions)
      .margin({ top: 6, right: 6 })
      .id('tip-code-copy')   // FIX-22: 结构导出用(Windows .code-copy aria-label「拷贝代码」), 不改可见界面
      .zIndex(1)   // FIX-22: 声明序提前(导出顺序 = Windows DOM: 拷贝钮在代码前), zIndex 保住层叠仍在代码之上
      .opacity(this.shown() ? 1 : 0)   // FIX-33: Windows .code-copy opacity 0 → :hover/:focus-visible 1
      .onHover((h: boolean) => { this.copyHover = h })   // LOC-F3h
      .hitTestBehavior(this.shown() ? HitTestMode.Default : HitTestMode.None)   // 平时点不到
      .animation({ duration: Th.dur(Motion.fast), curve: Motion.ease })
      .focusable(true)
      .onFocus(() => { this.focused = true })
      .onBlur(() => { this.focused = false })
      .onClick(() => this.copy())
      Scroll() {
        Text(this.code)
          .fontSize(Metrics.fontCode)
          .lineHeight(Metrics.codeLH)
          .fontFamily(FontStack.mono)
          .fontColor(this.tc(Th.c.label))
          .width('100%')
          .copyOption(CopyOptions.LocalDevice)
      }
      .constraintSize({ maxHeight: 320 })
      .width('100%')
      .scrollable(ScrollDirection.Vertical)
      .scrollBar(BarState.Auto)
      .backgroundColor(this.tc(Th.c.bgCode))
      .borderRadius(Metrics.radiusMd)
      .padding({ left: 12, right: 12, top: 10, bottom: 10 })
    }
    .width('100%')
    .margin({ top: this.gapBefore, bottom: 0 })
    .onHover((h: boolean) => { this.hovered = h })   // FIX-33: 整个代码块是悬停区(Windows .code-block:hover)
  }

  private copy(): void {
    const pm = pasteboard.getSystemPasteboard()
    const data = pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, this.code)
    pm.setData(data).then(() => {
      toast(t('stream.codeCopied', this.locale === 'en' ? 'en' : 'zh'), 'success', 2500)
    }).catch(() => {
      toast(t('stream.copyFailed', this.locale === 'en' ? 'en' : 'zh'), 'error', 2500)
    })
  }
}
