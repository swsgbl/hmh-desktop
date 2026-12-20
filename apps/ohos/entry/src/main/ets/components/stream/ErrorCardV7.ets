/**
 * 失败卡(LOC-F3b;Windows WFB1 components/stream/ErrorCard.tsx + app.css .status-chip / stream.css .err-*):
 * 符号 + 一句人话标题;原始错误(可含内核子进程的内部警告)只在「查看详情」里,默认折叠。
 * 地址无效 / 连不上时给「去配置」(打开设置 › 模型服务),地址无效另有一行说明;错误码笼统的(UNKNOWN 之类)不再单独显示成标签。
 * 展开态由父组件(StreamItemsView 的 openErr)持有并经 open 传进来(同 ThinkingBlock)。
 * 排版同 Windows:胶囊(下边距 6)→ 说明(下边距 10)→ 动作行(间距 12, 下边距 8;「去配置」与「查看详情」同一行, 原始错误的几块
 * 排在「查看详情」正下方、按先后, 首块上边距 8, 块间 6);溯源行(.err-meta)在 StreamItemsView 里。
 */
import { StreamItem, FailureEntry } from '../../model/StreamItems'
import { Th, Metrics, FontStack } from '../../theme/Theme'
import { t } from '../../model/I18n'
import { failureKind } from '../../model/Failures'

@Component
export struct ErrorCardV7 {
  @Prop it: StreamItem | null = null
  @Prop locale: string = 'zh'
  @Prop open: boolean = false
  onToggle: (id: string, open: boolean) => void = (id: string, open: boolean) => {}
  onSetupModel: () => void = () => {}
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
      this.chip(it)
      if (failureKind(it.failures, it.stopped) === 'invalid_url') {
        // .err-hint: 正文 13 / 行高 1.5, secondary, 下边距 10
        Text(this.L('stream.errModelHint'))
          .fontSize(Metrics.fontBody)
          .lineHeight(19.5)
          .fontColor(this.tc(Th.c.label2))
          .margin({ bottom: 10 })
      }
      Row({ space: 12 }) {
        if (this.needSetup(it)) {
          Button(this.L('comp.goSetup'))
            .fontSize(Metrics.fontCallout)
            .fontColor(this.tc(Th.c.label))
            .height(Metrics.controlHSm)
            .padding({ left: 8, right: 8, top: 0, bottom: 0 })
            .borderRadius(Metrics.radiusSm)
            .backgroundColor(this.tc(Th.c.bgElevated))
            .border({ width: 1, color: this.tc(Th.c.stroke) })
            .onClick(() => {
              this.onSetupModel()
            })
            .id('error-setup-model')
        }
        Column({ space: 0 }) {
          // .err-raw summary: callout, accent-text
          Text(this.L('stream.errDetails'))
            .fontSize(Metrics.fontCallout)
            .fontColor(this.tc(Th.c.accentText))
            .onClick(() => {
              this.onToggle(it.id, !this.open)
            })
            .id('error-raw-toggle')
          if (this.open) {
            Column({ space: 6 }) {
              ForEach(it.failures, (f: FailureEntry) => {
                // .err-raw pre: 上边距 8(pad 8×10, 最高 160 内滚动, 圆角 8, bg-code, mono, 可选中)
                Scroll() {
                  Text(f.code + '\n' + f.message)
                    .fontSize(Metrics.fontCode)
                    .lineHeight(Metrics.codeLH)
                    .fontFamily(FontStack.mono)
                    .fontColor(this.tc(Th.c.label))
                    .copyOption(CopyOptions.LocalDevice)
                }
                .constraintSize({ maxHeight: 160 })
                .scrollable(ScrollDirection.Vertical)
                .scrollBar(BarState.Auto)
                .padding({ left: 10, right: 10, top: 8, bottom: 8 })
                .backgroundColor(this.tc(Th.c.bgCode))
                .borderRadius(Metrics.radiusMd)
              }, (f: FailureEntry, i: number) => `ef:${i}:${f.code}:${f.message}`)
            }
            .margin({ top: 8 })
            .alignItems(HorizontalAlign.Start)
          }
        }
        .layoutWeight(1)
        .alignItems(HorizontalAlign.Start)
      }
      .width('100%')
      .alignItems(VerticalAlign.Center)
      .margin({ bottom: 8 })
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  /** .status-chip: 高 22, 内边距 0 9, 圆角 full, fill-secondary, callout;6px 圆点与文字同色(失败 red-text / 已停止 gray-text) */
  @Builder
  chip(it: StreamItem) {
    Row({ space: 6 }) {
      Row().width(6).height(6).borderRadius(3).linearGradient(Th.solid(this.chipColor(it)))
      Text(this.L('stream.errKind.' + failureKind(it.failures, it.stopped)))
        .fontSize(Metrics.fontCallout)
        .fontColor(this.chipColor(it))
        .maxLines(1)
    }
    .height(Metrics.controlHSm)
    .padding({ left: 9, right: 9 })
    .borderRadius(Metrics.radiusFull)
    .backgroundColor(this.tc(Th.c.fillSecondary))
    .alignItems(VerticalAlign.Center)
    .margin({ bottom: 6 })
  }

  private chipColor(it: StreamItem): string {
    return this.tc(failureKind(it.failures, it.stopped) === 'stopped' ? Th.c.grayText : Th.c.redText)
  }

  /** 「去配置」只给地址无效 / 连不上(Windows (kind === 'invalid_url' || kind === 'unreachable') && setupModel !== undefined) */
  private needSetup(it: StreamItem): boolean {
    const kind = failureKind(it.failures, it.stopped)
    return kind === 'invalid_url' || kind === 'unreachable'
  }
}
