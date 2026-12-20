/**
 * 思考块(LOC-F3b;Windows WFB1 components/stream/ThinkingBlock.tsx + stream.css .think-*):模型的思考与正文分开渲染,
 * 排在这一轮回答的上方。默认折叠成一行:Brain 图标 + 标题(思考中… / 思考了 N 秒)+ 最新一行的截断预览;点开看全文(限高、可滚动)。
 * 与工具折叠行同一族(fill-tertiary 底、圆角 10、无边框),但占满整栏,与回答同宽。
 * 展开态由父组件(StreamItemsView 的 openThink)持有并经 open 传进来:进行中的思考块每来一段都会重建节点,
 * 状态放在这里会被重置成折叠;用户点开过的块保持展开,运行结束后也留着。
 * 平台: 无参 @Builder 不随状态重跑 → 展开体直接写在 build()(同 ToolRowCard)。
 */
import { StreamItem } from '../../model/StreamItems'
import { Th, Metrics, Motion } from '../../theme/Theme'
import { LucideIcon } from '../LucideIcon'
import { t } from '../../model/I18n'
import { thinkingPreview } from '../../model/RunFeedback'
import { thinkTitle } from '../../model/StreamUi'

@Component
export struct ThinkingBlock {
  @Prop it: StreamItem | null = null
  @Prop locale: string = 'zh'
  @Prop open: boolean = false
  onToggle: (id: string, open: boolean) => void = (id: string, open: boolean) => {}
  @StorageProp('themeRev') themeRev: number = 0
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }
  private L(k: string): string {
    return t(k, this.locale === 'en' ? 'en' : 'zh')
  }

  build() {
    if (this.it !== null) {
      this.block(this.it as StreamItem)
    }
  }

  @Builder
  block(it: StreamItem) {
    Column({ space: 0 }) {
      Row({ space: 8 }) {
        LucideIcon({ name: 'brain', side: 16, color: this.tc(Th.c.label2) })
        Text(this.title(it))
          .fontSize(Metrics.fontBody)
          .fontColor(this.tc(Th.c.label))
          .maxLines(1)
          .flexShrink(0)
        if (it.thinkEndedAt < 0) {
          // 预览只在思考进行中显示(Windows {live && <span className="think-preview">})
          Text(thinkingPreview(it.text))
            .fontSize(Metrics.fontCallout)
            .fontColor(this.tc(Th.c.label2))
            .layoutWeight(1)
            .maxLines(1)
            .textOverflow({ overflow: TextOverflow.Ellipsis })
        }
        LucideIcon({ name: 'chevron-right', side: 12, color: this.tc(Th.c.label3) })
          .rotate({ angle: this.open ? 90 : 0 })
          .animation({ duration: Th.dur(120), curve: Motion.ease })
      }
      .width('100%')
      .constraintSize({ minHeight: 30 })
      .padding({ left: 10, right: 8, top: 4, bottom: 4 })
      .alignItems(VerticalAlign.Center)
      .onClick(() => {
        this.onToggle(it.id, !this.open)
      })
      if (this.open) {
        // 展开体: .think-body pad 0 6 6; .think-text = 分组单元格(正文 13 / 行高 1.5 = 19.5, secondary, 最高 220 内滚动, 可选中)
        Column({ space: 0 }) {
          Scroll() {
            Text(it.text)
              .fontSize(Metrics.fontBody)
              .lineHeight(19.5)
              .fontColor(this.tc(Th.c.label2))
              .width('100%')
              .copyOption(CopyOptions.LocalDevice)
          }
          .constraintSize({ maxHeight: 220 })
          .width('100%')
          .scrollable(ScrollDirection.Vertical)
          .scrollBar(BarState.Auto)
          .padding({ left: 10, right: 10, top: 8, bottom: 8 })
          .backgroundColor(this.tc(Th.c.bgGroupedCell))
          .borderRadius(Metrics.radiusMd)
          .shadow({ radius: 4, color: '#0a000000', offsetX: 0, offsetY: 1 } as ShadowOptions)
        }
        .width('100%')
        .padding({ left: 6, right: 6, bottom: 6 })
      }
    }
    .width('100%')
    .borderRadius(Metrics.radiusCard)
    .backgroundColor(this.tc(Th.c.fillTertiary))
  }

  private title(it: StreamItem): string {
    const u = thinkTitle(it)
    return this.L(u.key).replace('{n}', String(u.n))
  }
}
