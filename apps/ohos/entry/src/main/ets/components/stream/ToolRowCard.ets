/**
 * v7 O3-10 E4 工具调用卡(基准 W3 15f63cf components/stream/ToolRows.tsx + stream.css L51-75):
 *   单工具 ToolCard: details.tool-card > summary.tool-row(类别图标 16 + tool-name mono ellipsis + tool-status(ml auto gap 5) + chevron-right 12 label-tertiary, open 时 rotate 90)
 *     · 状态 = running→spinner+「执行中…」/ error→x(red)+「失败」/ done→check(green)+ (耗时 ?? 「完成」)
 *     · 展开BODY = .tool-detail(pad 0 6 6, gap 4) > section.tool-cell(r8 bg-grouped-cell shadow-sm) > .tool-cell-k(pad 5 10 0 callout secondary) + pre.tool-io(pad 3 10 8 mono)
 *     · 有输出时参数/输出各一白格; 无输出只有参数格; **展开体不再重复一行工具名**(Windows ToolRow 的 detail 只有 toolArgs / toolOutput 两格, FIX-17 ①)
 *   分组(连续 ≥2 个已完成工具, groupTools 在 StreamItems.ets): summary.tool-row.group(steps 图标 accent, tool-name=「N 个步骤」, tool-group-meta 去重名 ` · ` callout tertiary ellipsis, chevron)
 *     · BODY(FIX-17 ① = Windows ToolGroup L89-100) = 每个工具一张**单工具卡 ToolRow**(类别图标 + 工具名 + 状态「完成 · 耗时 / 失败 / 执行中…」+ chevron),
 *       每行自己还能再点开看「参数」「输出」(各自独立 open); 组内卡 .tool-group-body .tool-card = bg-grouped-cell + shadow-sm + 无 maxWidth(stream.css L72)
 *   CSS: .tool-card/.tool-group align-self start, max-w 620, r10, bg fill-tertiary; .tool-row gap 8 min-h 30 pad 4 8 4 10; .tool-status mono 12 secondary; .tool-mark error 红。
 * 监督者: 行尾用 chevron(不用眼睛)。
 * 平台: `<details>` 原生展开 → @State open; 无参 @Builder 不随状态重跑 → 展开体直接写在 build();
 *        组内每个工具 = 独立 @Component(自持 open), ForEach key 带 id + 完成态(审批卡踩过的坑: 节点复用不重画; 完成态一变节点重建, open 回闭合 = Windows details 重建语义)。
 */
import { StreamItem, ToolBlock, ToolGroup, toolCategory, toolStateOf, fmtDuration, groupMeta } from '../../model/StreamItems'
import { Th, Metrics, FontStack, Motion } from '../../theme/Theme'
import { LucideIcon } from '../LucideIcon'
import { MotionSpinner } from '../MotionSpinner'
import { t } from '../../model/I18n'

/** 单工具卡(顶层独立行 / 组内嵌套行共用)。Windows ToolRows.tsx ToolRow(L66-87)。 */
@Component
struct ToolCard {
  @Prop it: StreamItem | null = null
  @Prop locale: string = 'zh'
  onOpen: (id: string, open: boolean) => void = (id: string, open: boolean) => {}
  @Prop flat: boolean = false   // 组内: bg-grouped-cell + shadow-sm + 撑满(不 620 限宽)
  @State open: boolean = false
  @StorageProp('themeRev') themeRev: number = 0
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }
  private L(k: string): string {
    return t(k, this.locale === 'en' ? 'en' : 'zh')
  }

  build() {
    if (this.it !== null) {
      this.card(this.it as StreamItem)
    }
  }

  @Builder
  card(it: StreamItem) {
    Column({ space: 0 }) {
      Row({ space: 8 }) {
        LucideIcon({ name: toolCategory(it.name), side: 16, color: this.tc(Th.c.label2) })
        Text(it.name)
          .fontSize(Metrics.fontCode)
          .fontFamily(FontStack.mono)
          .fontColor(this.tc(Th.c.label))
          .flexShrink(1)   // O3-17: Windows .tool-card align-self:flex-start 贴合内容(非通栏); layoutWeight 会撑满 → flexShrink
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        this.statusOf(it)
        LucideIcon({ name: 'chevron-right', side: 12, color: this.tc(Th.c.label3) })
          .rotate({ angle: this.open ? 90 : 0 })
          .animation({ duration: Th.dur(120), curve: Motion.ease })
      }
      .constraintSize({ minHeight: 30 })
      .padding({ left: 10, right: 8, top: 4, bottom: 4 })
      .onClick(() => {
        this.open = !this.open
        this.onOpen(it.id, this.open)
      })
      if (this.open) {
        Column({ space: 4 }) {
          this.detailCells(it)
        }
        .constraintSize({ minWidth: '100%' })   // O3-17: 展开后详情格撑到卡宽(不用 width 以免收起态撑满)
        .padding({ left: 6, right: 6, bottom: 6 })
      }
    }
    .backgroundColor(this.tc(this.flat ? Th.c.bgGroupedCell : Th.c.fillTertiary))
    .borderRadius(Metrics.radiusCard)
    .alignSelf(ItemAlign.Start)
    .constraintSize({ maxWidth: this.flat ? '100%' : 620 })   // O3-17: 不设 width, 由内容撑(Windows .tool-card align-self:flex-start)
    .shadow(this.flat ? { radius: 4, color: '#0a000000', offsetX: 0, offsetY: 1 } as ShadowOptions : { radius: 0, color: Color.Transparent, offsetX: 0, offsetY: 0 } as ShadowOptions)
  }

  /** 状态文字(Windows ToolRows Status L52-60: running→spinner+toolRunning / error→x+toolFailed / done→check+(duration ?? toolDone)) */
  @Builder
  statusOf(it: StreamItem) {
    // O3-17: Windows .tool-status = inline-flex gap 5(图标与文字之间), 图标 12(不是 Row 的 8 / 14)
    Row({ space: 5 }) {
      if (toolStateOf(it) === 'running') {
        MotionSpinner({ side: Metrics.spinnerSize, color: this.tc(Th.c.accent) })
        Text(this.L('stream.toolRunning'))
          .fontSize(Metrics.fontCode)
          .fontFamily(FontStack.mono)
          .fontColor(this.tc(Th.c.label2))
      } else if (toolStateOf(it) === 'error') {
        LucideIcon({ name: 'x', side: 12, color: this.tc(Th.c.redText) })   // LOC-F3h:Windows stream.css L61 .tool-status[data-state='error'] .tool-mark = red-text; 描边 1.75
        Text(this.L('stream.toolFailed'))
          .fontSize(Metrics.fontCode)
          .fontFamily(FontStack.mono)
          .fontColor(this.tc(Th.c.label2))
      } else {
        LucideIcon({ name: 'check', side: 12, color: this.tc(Th.c.greenText) })   // LOC-F3h:Windows stream.css L60 .tool-mark = green-text; 描边 1.75
        Text(fmtDuration(it.startedAt, it.completedAt) !== '' ? fmtDuration(it.startedAt, it.completedAt) : this.L('stream.toolDone'))
          .fontSize(Metrics.fontCode)
          .fontFamily(FontStack.mono)
          .fontColor(this.tc(Th.c.label2))
      }
    }
    .alignItems(VerticalAlign.Center)
  }

  /** 展开白格(Windows section.tool-cell): 只有「参数」「输出」两格(FIX-17 ① 去掉工具名行) */
  @Builder
  detailCells(it: StreamItem) {
    Column({ space: 4 }) {
      Column({ space: 0 }) {
        this.ioCell(this.L('stream.toolArgs'), it.argsPreview, Th.c.label)
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)
      .backgroundColor(this.tc(Th.c.bgGroupedCell))
      .borderRadius(Metrics.radiusMd)
      .shadow({ radius: 4, color: '#0a000000', offsetX: 0, offsetY: 1 } as ShadowOptions)
      if (it.outputPreview !== null && it.outputPreview !== '') {
        Column({ space: 0 }) {
          this.ioCell(this.L('stream.toolOutput'), it.outputPreview as string, Th.c.label2)
        }
        .width('100%')
        .alignItems(HorizontalAlign.Start)
        .backgroundColor(this.tc(Th.c.bgGroupedCell))
        .borderRadius(Metrics.radiusMd)
        .shadow({ radius: 4, color: '#0a000000', offsetX: 0, offsetY: 1 } as ShadowOptions)
      }
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  ioCell(k: string, body: string, fg: string) {
    if (body !== '') {
      Column({ space: 0 }) {
        Text(k)
          .fontSize(Metrics.fontCallout)
          .fontColor(this.tc(Th.c.label2))
          .padding({ left: 10, right: 10, top: 5 })
          .width('100%')
        Scroll() {
          Text(body)
            .fontSize(Metrics.fontCode)
            .lineHeight(Metrics.codeLH)
            .fontFamily(FontStack.mono)
            .fontColor(this.tc(fg))
            .width('100%')
            .copyOption(CopyOptions.LocalDevice)
        }
        .constraintSize({ maxHeight: 220 })
        .width('100%')
        .scrollable(ScrollDirection.Vertical)
        .scrollBar(BarState.Auto)
        .padding({ left: 10, right: 10, bottom: 8 })
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)
    }
  }
}

@Component
export struct ToolRowCard {
  @Prop block: ToolBlock | null = null
  @Prop locale: string = 'zh'
  @State open: boolean = false
  onOpen: (id: string, open: boolean) => void = (id: string, open: boolean) => {}
  @StorageProp('themeRev') themeRev: number = 0
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }
  private L(k: string): string {
    return t(k, this.locale === 'en' ? 'en' : 'zh')
  }

  build() {
    if (this.block !== null && this.block.isGroup) {
      this.groupCard(this.block.group as ToolGroup)
    } else if (this.block !== null && this.block.tool !== null) {
      ToolCard({ it: this.block.tool as StreamItem, locale: this.locale, onOpen: (id: string, open: boolean) => this.onOpen(id, open) })
    }
  }

  // ---- 分组卡「N 个步骤」(Windows ToolGroup L89-100): 展开体 = 每个工具一张 ToolRow ----
  @Builder
  groupCard(g: ToolGroup) {
    Column({ space: 0 }) {
      Row({ space: 8 }) {
        LucideIcon({ name: 'steps', side: 16, color: this.tc(Th.c.accentText) })   // LOC-F3h:Windows stream.css L69 .tool-row.group .tool-icon = accent-text
        Text(this.L('stream.toolGroup').replace('{n}', g.tools.length.toString()))
          .fontSize(Metrics.fontCode)
          .fontFamily(FontStack.mono)
          .fontColor(this.tc(Th.c.label))
          .flexShrink(0)
        Text(groupMeta(g.tools))
          .fontSize(Metrics.fontCallout)
          .fontColor(this.tc(Th.c.label3))
          .flexShrink(1)   // O3-17: 同上, 贴合内容
          .maxLines(1)
          .textOverflow({ overflow: TextOverflow.Ellipsis })
        LucideIcon({ name: 'chevron-right', side: 12, color: this.tc(Th.c.label3) })
          .rotate({ angle: this.open ? 90 : 0 })
          .animation({ duration: Th.dur(120), curve: Motion.ease })
      }
      .constraintSize({ minHeight: 30 })
      .padding({ left: 10, right: 8, top: 4, bottom: 4 })
      .onClick(() => {
        this.open = !this.open
        this.onOpen(g.id, this.open)
      })
      if (this.open) {
        Column({ space: 4 }) {
          ForEach(this.safeTools(g), (it: StreamItem, i: number) => {
            ToolCard({ it: it, locale: this.locale, flat: true, onOpen: (id: string, open: boolean) => this.onOpen(id, open) })
          }, (it: StreamItem, i: number) => `g:${g.id}:${i}:${it.id}:${toolStateOf(it)}`)
        }
        .width('100%')
        .padding({ left: 6, right: 6, bottom: 6 })
      }
    }
    .backgroundColor(this.tc(Th.c.fillTertiary))
    .borderRadius(Metrics.radiusCard)
    .alignSelf(ItemAlign.Start)
    .constraintSize({ maxWidth: 620 })
  }

  /** @Prop group.tools 可能读成 undefined → 守卫 */
  private safeTools(g: ToolGroup): StreamItem[] {
    return g !== null && g !== undefined && Array.isArray(g.tools) ? g.tools : []
  }
}
