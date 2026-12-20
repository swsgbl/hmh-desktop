/**
 * v7 O3-10 E2 助手正文 Markdown 子集排版(基准 W3 15f63cf components/stream/markdown.tsx + stream.css L18-31)。
 *   块(parseBlocks, model/StreamItems.ets): text(prose 15/24, pre-wrap) / heading h1-h3(20-26 / 17-22 / 15-20 semibold, h4-6 同 h3, margin 12 0 4, 首块 0)
 *   / list(margin 6 0, gap 12 → 行距 36; marker 宽 12 右对齐(• 中心 ≈ +7), 文字 x +22; Windows 像素实测) / quote(左 3 fill-secondary 竖线, pad 1 0 1 12, label-secondary, margin 8 0)
 *   / code → CodeBlock.ets
 *   行内(tokenizeInline): 顺序 → code(bg fill-secondary r4 pad 1×5 mono 12) / strong(600) / em(斜体) / link(accent-text 下划线, 点击 = pasteboard 拷贝 + Toast「已拷贝链接」, 不跳转)。
 *   模型输出永远只当文本渲染(Text 纯文本, 不 RichText/WebView)。
 * 平台约束: 无参 @Builder 不随 @State 重跑 → 行内 token 在独立 @Component InlineText 中按数组 ForEach 渲染。
 */
import { MdBlock, InlineTok, parseBlocks, tokenizeInline } from '../../model/StreamItems'
import { FontStack, Th, Metrics } from '../../theme/Theme'
import { CodeBlock } from './CodeBlock'
import { toast } from '../Toast'
import { t } from '../../model/I18n'
import { pasteboard } from '@kit.BasicServicesKit'
import { TipAnchor, tipSchedule, tipHide } from '../Tooltip'
import { MeasureText, MeasureOptions } from '@kit.ArkUI'

/** LOC-3Td: 链接提示的锚点。悬停事件给的 area 是整段的矩形(Span 自己的矩形这台机器上拿不到):
 *  整段只有一行、且链接是最左边的 token(i === 0)时, 锚点收窄到链接文字本身(宽度用同一个字号量出来);
 *  其余情况(链接在句子中间、或整段不止一行)只能用整段的矩形 —— 提示落在整段下方、以整段为中心。 */
export function linkAnchor(box: TipAnchor, i: number, lineHeight: number, linkWidth: number): TipAnchor {
  const a = new TipAnchor()
  a.x = box.x
  a.y = box.y
  a.w = box.w
  a.h = box.h
  if (i === 0 && box.h <= lineHeight + 0.5 && linkWidth > 0 && linkWidth <= box.w) {
    a.w = linkWidth
  }
  return a
}

@Component
export struct MarkdownView {
  @Prop text: string = ''
  @Prop markdown: boolean = true
  @Prop locale: string = 'zh'
  @StorageProp('themeRev') themeRev: number = 0
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }

  build() {
    Column({ space: 0 }) {
      if (this.blocks().length === 0) {
        // 空段落:流式起始态仍保留一行高(Windows 空文本 .turn-text 占位)
        Text(' ')
          .fontSize(Metrics.fontProse)
          .lineHeight(Metrics.proseLH)
          .width('100%')
      }
      ForEach(this.blocks(), (b: MdBlock, i: number) => {
        if (b.kind === 'code') {
          CodeBlock({ code: b.body, lang: b.lang, locale: this.locale, gapBefore: gapBefore(i === 0 ? '' : this.blocks()[i - 1].kind, 'code') })
        } else if (b.kind === 'heading') {
          Text(b.text)
            .fontSize(b.level === 1 ? Metrics.fontProseH1 : b.level === 2 ? Metrics.fontProseH2 : Metrics.fontProseH3)
            .lineHeight(b.level === 1 ? Metrics.proseH1LH : b.level === 2 ? Metrics.proseH2LH : Metrics.proseH3LH)
            .fontWeight(600)
            .fontColor(this.tc(Th.c.label))
            .width('100%')
            .margin({ top: gapBefore(i === 0 ? '' : this.blocks()[i - 1].kind, 'heading') })   // O3-17: Windows 普通流 margin 折叠 = max(前块 bottom, 本块 top)
            .id('pr-heading')   // FIX-22: 只用于结构导出(Windows markdown.tsx 的 <h1-h6> = heading), 不改可见界面
        } else if (b.kind === 'list') {
          Column({ space: 12 }) {   // O3-17: Windows 像素行距 36 = li 24(行高) + 12; 末项到代码块顶 16(= ul margin 6 + code margin 8 + 余量)
            ForEach(b.items, (li: string, j: number) => {
              Row({ space: 0 }) {
                // O3-17: Windows <li> 的 ::marker 悬在文字框外(像素: • 中心 x+7, 文字 x+22)
                Text(b.ordered ? (j + 1).toString() + '.' : '•')
                  .fontSize(Metrics.fontProse)
                  .lineHeight(Metrics.proseLH)
                  .fontColor(this.tc(Th.c.label2))
                  .textAlign(TextAlign.End)
                  .width(12)
                  .flexShrink(0)
                Row({ space: 0 }) {
                  InlineText({ toks: tokenizeInline(li), locale: this.locale })
                }
                .layoutWeight(1)
                .padding({ left: 10 })
              }
              .width('100%')
              .alignItems(VerticalAlign.Top)
            }, (li: string, j: number) => `li:${i}:${j}:${li.length}`)
          }
          .width('100%')
          .alignItems(HorizontalAlign.Start)
          .margin({ top: gapBefore(i === 0 ? '' : this.blocks()[i - 1].kind, 'list') })
        } else if (b.kind === 'quote') {
          Row({ space: 0 }) {
            Row()
              .width(3)
              .height('100%')
              .backgroundColor(this.tc(Th.c.fillSecondary))
              .flexShrink(0)
            Text(b.body)
              .fontSize(Metrics.fontProse)
              .lineHeight(Metrics.proseLH)
              .fontColor(this.tc(Th.c.label2))
              .layoutWeight(1)
              .padding({ left: 12, top: 1, bottom: 1 })
          }
          .width('100%')
          .alignItems(VerticalAlign.Top)
          .margin({ top: gapBefore(i === 0 ? '' : this.blocks()[i - 1].kind, 'quote') })
        } else {
          // text: 连续两个 text 块间 8(stream.css .turn-text + .turn-text)
          Column({ space: 0 }) {
            InlineText({ toks: tokenizeInline(b.body), locale: this.locale })
          }
          .width('100%')
          .alignItems(HorizontalAlign.Start)
          .margin({ top: gapBefore(i === 0 ? '' : this.blocks()[i - 1].kind, 'text') })
        }
      }, (b: MdBlock, i: number) => `b:${i}:${b.kind}:${b.body.length}:${b.text.length}`)
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
    // O3-17: 最后一块的 bottom margin 留在 turn 内(Windows .turn padding 2px 隔住, 不与 .stream-col gap 折叠)
    .margin({ bottom: this.lastBottom() })
  }

  private lastBottom(): number {
    const bs = this.blocks()
    return bs.length > 0 ? ownBottom(bs[bs.length - 1].kind) : 0
  }

  private blocks(): MdBlock[] {
    return parseBlocks(this.text, this.markdown)
  }
}

/** 块自身的 CSS margin(stream.css): heading 12/4 · list 6/6 · quote 8/8 · code 8/8 · text 0/0(text+text 才 8)。 */
function ownTop(kind: string): number {
  switch (kind) {
    case 'heading': return 12
    case 'list': return 6
    case 'quote': return 8
    case 'code': return 8
    default: return 0
  }
}
function ownBottom(kind: string): number {
  switch (kind) {
    case 'heading': return 4
    case 'list': return 6
    case 'quote': return 8
    case 'code': return 8
    default: return 0
  }
}

/** O3-17: Windows markdown 块在普通流里相邻 margin 折叠 = max(A.bottom, B.top); text+text 为 8(.turn-text + .turn-text)。
 *  ArkUI Column 子项 margin 不叠加也不折叠 → 只设 top, 值取折叠结果。首块 top 0。 */
export function gapBefore(prev: string, cur: string): number {
  if (!prev) return 0
  if (prev === 'text' && cur === 'text') return 8
  return Math.max(ownBottom(prev), ownTop(cur))
}

/** 行内 token 渲染:code / strong / em / link; 独立组件让 @Prop 数组替换触发重绘 */
@Component
export struct InlineText {
  @Prop toks: InlineTok[] = []
  @Prop locale: string = 'zh'
  @StorageProp('themeRev') themeRev: number = 0
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }

  build() {
    if (Array.isArray(this.toks) && this.toks.length > 0) {
      // ArkUI Text 行内混排只能用 Span; 流式追加时整段重建
      Text() {
        ForEach(this.toks, (t: InlineTok, i: number) => {
          if (t.kind === 'code') {
            Span(t.text)
              .fontFamily(FontStack.mono)
              .fontSize(Metrics.fontCode)
              .fontColor(this.tc(Th.c.label2))
            // Span 不支持 backgroundColor/padding/圆角(SDK span.d.ts L104 通用属性不可用): 行内代码只能 mono + label2 字色; 平台约束, 记入结论
          } else if (t.kind === 'strong') {
            Span(t.text).fontWeight(700).fontColor(this.tc(Th.c.label))
          } else if (t.kind === 'em') {
            Span(t.text).fontStyle(FontStyle.Italic).fontColor(this.tc(Th.c.label))
          } else if (t.kind === 'link') {
            Span(t.text)
              .fontColor(this.tc(Th.c.accentText))
              .decoration({ type: TextDecorationType.Underline, color: this.tc(Th.c.accentText) })
              .onHover((h: boolean, e: HoverEvent) => {
                if (h) {
                  const box = TipAnchor.from(e.target.area)
                  if (box.w > 0 && box.h > 0) {
                    const opts: MeasureOptions = { textContent: t.text, fontSize: Metrics.fontProse }
                    tipSchedule(t.url, linkAnchor(box, i, Metrics.proseLH, MeasureText.measureText(opts)))
                    return
                  }
                }
                tipHide()
              })
              .onClick(() => { tipHide(); this.copyLink(t.url) })
          } else {
            Span(t.text).fontColor(this.tc(Th.c.label))
          }
        }, (t: InlineTok, i: number) => `t:${i}:${t.kind}:${t.text.length}`)
      }
      .fontSize(Metrics.fontProse)
      .lineHeight(Metrics.proseLH)
      .width('100%')
      .copyOption(CopyOptions.LocalDevice)
    }
  }

  /** 链接点击 = 拷贝地址(Windows markdown.tsx link onClick = copy(url), 不跳转) */
  private copyLink(url: string): void {
    const pm = pasteboard.getSystemPasteboard()
    const data = pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, url)
    pm.setData(data).then(() => {
      toast(t('stream.linkCopied', this.locale === 'en' ? 'en' : 'zh'), 'success', 2500)
    }).catch(() => {
      toast(t('stream.copyFailed', this.locale === 'en' ? 'en' : 'zh'), 'error', 2500)
    })
  }
}
