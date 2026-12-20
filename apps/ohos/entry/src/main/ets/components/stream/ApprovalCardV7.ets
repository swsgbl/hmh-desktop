/**
 * v7 O3-10 E5 审批卡(基准 W3 15f63cf components/stream/ApprovalCard.tsx + stream.css L76-89; 与 Windows 逐行对齐):
 *   article.turn.approval-card(align stretch, max-w 100%, pad 14×16, r14, bg-elevated, shadow-md 0.5)
 *   head(gap 10, mb 6): approval-icon(TriangleAlert 20, 色 = 橙 / 已决定→绿(批准) / 灰(拒绝)) + approval-title(prose-h3「需要批准:工具名」)
 *   risk(it.risk 有才显, body 1.5 secondary, ml 30, mb 10)
 *   fields(r8 grouped-cell shadow-sm pad 2 0): 「目标」(k 宽 36 callout secondary, v mono) / 「权限」(v = scope 文案)
 *   args(pre pad 8×10 max-h 160 bg-code r8 mono secondary pre-wrap, mb 12)
 *   decided===null → actions 右对齐 gap 8: bordered「拒绝」+ primary「批准」(busy 时禁用)
 *   decided → .approval-decided 右对齐 gap 6 min-h 24 callout secondary + check/x 12「已批准 / 已拒绝」
 *   scope = approvalScopeOf(tool)(write/delete/exec/net/read/tool), 展示文案 Windows i18n scope*。
 * 数据源 = StreamItem(kind approval); 点击 = onDecide(id, granted)(WorkspacePane 先 store.decideApproval 再 POST /api/approve)。
 */
import { StreamItem, approvalTargetOf, approvalScopeOf, ApprovalScope } from '../../model/StreamItems'
import { Th, Metrics, FontStack } from '../../theme/Theme'
import { LucideIcon } from '../LucideIcon'
import { t } from '../../model/I18n'

@Component
export struct ApprovalCardV7 {
  @Prop item: StreamItem | null = null
  @Prop locale: string = 'zh'
  @Prop busy: boolean = false
  onDecide: (id: string, granted: boolean) => void = (id: string, granted: boolean) => {}
  @State rejectHover: boolean = false
  @State approveHover: boolean = false
  @StorageProp('themeRev') themeRev: number = 0
  private tc(v: string): string {
    return this.themeRev >= 0 ? v : v
  }
  private L(k: string): string {
    return t(k, this.locale === 'en' ? 'en' : 'zh')
  }

  build() {
    if (this.item !== null) {
      Column({ space: 0 }) {
        // head
        Row({ space: 10 }) {
          LucideIcon({ name: 'triangle-alert', side: 20, color: this.tc(this.tone()) })   // LOC-F3h:Windows stream/ApprovalCard.tsx L57 size 20、描边 1.75
          Text(this.L('stream.needAppr') + ':' + this.it().name)
            .fontSize(Metrics.fontProseH3)
            .lineHeight(Metrics.proseH3LH)
            .fontWeight(600)
            .fontColor(this.tc(Th.c.label))
            .layoutWeight(1)
        }
        .width('100%')
        .alignItems(VerticalAlign.Top)
        .margin({ bottom: 6 })
        // risk
        if (this.it().risk !== '') {
          Text(this.it().risk)
            .fontSize(Metrics.fontBody)
            .lineHeight(19.5)
            .fontColor(this.tc(Th.c.label2))
            .width('100%')
            .padding({ left: 30 })
            .margin({ bottom: 10 })
        }
        // fields
        Column({ space: 0 }) {
          this.field(this.L('stream.apprTarget'), approvalTargetOf(this.it().argsPreview), true)
          Row().width('100%').height(0.5).backgroundColor(this.tc(Th.c.separator))
          this.field(this.L('stream.apprScope'), this.scopeText(approvalScopeOf(this.it().name)), false)
        }
        .width('100%')
        .backgroundColor(this.tc(Th.c.bgGroupedCell))
        .borderRadius(Metrics.radiusMd)
        .shadow({ radius: 4, color: '#0a000000', offsetX: 0, offsetY: 1 } as ShadowOptions)
        .padding({ top: 2, bottom: 2 })
        .margin({ bottom: 8 })
        // args
        if (this.it().argsPreview !== '') {
          Scroll() {
            Text(this.it().argsPreview)
              .fontSize(Metrics.fontCode)
              .lineHeight(Metrics.codeLH)
              .fontFamily(FontStack.mono)
              .fontColor(this.tc(Th.c.label2))
              .width('100%')
              .copyOption(CopyOptions.LocalDevice)
          }
          .constraintSize({ maxHeight: 160 })
          .width('100%')
          .scrollable(ScrollDirection.Vertical)
          .scrollBar(BarState.Auto)
          .backgroundColor(this.tc(Th.c.bgCode))
          .borderRadius(Metrics.radiusMd)
          .padding({ left: 10, right: 10, top: 8, bottom: 8 })
          .margin({ bottom: 12 })
        }
        // actions | decided
        if (this.it().decided === null) {
          Row({ space: 8 }) {
            Row() {
              Text(this.L('stream.reject'))
                .fontSize(Metrics.fontBody)
                .fontColor(this.tc(Th.c.label))
            }
            .height(Metrics.controlHSm)
            .padding({ left: 14, right: 14 })
            .borderRadius(Metrics.btnRadius)
            .border({ width: 1, color: this.rejectHover ? this.tc(Th.c.label2) : this.tc(Th.c.stroke) })
            .backgroundColor(this.rejectHover ? this.tc(Th.c.fillTertiary) : Color.Transparent)
            .opacity(this.busy ? 0.4 : 1)
            .onClick(() => {
              if (!this.busy) {
                this.onDecide(this.it().id, false)
              }
            })
            .onHover((h: boolean) => {
              this.rejectHover = h
            })
            Row() {
              Text(this.L('stream.approve'))
                .fontSize(Metrics.fontBody)
                .fontWeight(FontWeight.Medium)
                .fontColor(this.tc(Th.c.onAccent))
            }
            .height(Metrics.controlHSm)
            .padding({ left: 16, right: 16 })
            .borderRadius(Metrics.btnRadius)
            .linearGradient(Th.solid(this.approveHover ? this.tc(Th.c.brandHover) : this.tc(Th.c.accent)))
            .opacity(this.busy ? 0.4 : 1)
            .onClick(() => {
              if (!this.busy) {
                this.onDecide(this.it().id, true)
              }
            })
            .onHover((h: boolean) => {
              this.approveHover = h
            })
          }
          .width('100%')
          .justifyContent(FlexAlign.End)
        } else {
          Row({ space: 6 }) {
            LucideIcon({ name: this.decidedGranted() ? 'check' : 'x', side: 12, color: this.tc(Th.c.label2) })   // LOC-F3h:Windows L79 size 12、描边 1.75
            Text(this.decidedGranted() ? this.L('stream.approvalGranted') : this.L('stream.approvalRejected'))
              .fontSize(Metrics.fontCallout)
              .fontColor(this.tc(Th.c.label2))
          }
          .constraintSize({ minHeight: 24 })
          .width('100%')
          .justifyContent(FlexAlign.End)
          .alignItems(VerticalAlign.Center)
        }
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)
      .padding({ left: 16, right: 16, top: 14, bottom: 14 })
      .backgroundColor(this.tc(Th.c.bgElevated))
      .borderRadius(Metrics.radiusSheet)
      .shadow({ radius: 16, color: '#22000000', offsetX: 0, offsetY: 4 } as ShadowOptions)
    }
  }

  @Builder
  field(k: string, v: string, mono: boolean) {
    Row({ space: 10 }) {
      Text(k)
        .fontSize(Metrics.fontCallout)
        .fontColor(this.tc(Th.c.label2))
        .width(36)
        .flexShrink(0)
      Text(v)
        .fontSize(mono ? Metrics.fontCode : Metrics.fontBody)
        .fontFamily(mono ? FontStack.mono : FontStack.sans)
        .fontColor(this.tc(Th.c.label))
        .layoutWeight(1)
    }
    .width('100%')
    .constraintSize({ minHeight: 28 })
    .padding({ left: 10, right: 10, top: 4, bottom: 4 })
    .alignItems(VerticalAlign.Center)
  }

  /** 图标色: 待决定 橙 / 已批准 绿 / 已拒绝 灰(Windows ApprovalCard tone) */
  /** ArkTS 严苛: @Prop 不随 if 收窄; 所有 this.item.x 读取一律走 it()(build 已判非空) */
  private it(): StreamItem {
    return this.item !== null ? this.item : new StreamItem()
  }

  private decidedGranted(): boolean {
    return this.item !== null && this.it().decided === true
  }

  private tone(): string {
    if (this.item === null || this.it().decided === null) {
      return Th.c.orangeText
    }
    return this.item !== null && this.item.decided === true ? Th.c.greenText : Th.c.grayText
  }

  private scopeText(s: ApprovalScope): string {
    const k = 'stream.scope.' + s
    return this.L(k)
  }
}
